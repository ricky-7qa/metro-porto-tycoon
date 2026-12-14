import { readFileSync, writeFileSync } from 'node:fs';

const FILE = 'data/metro-network.js';
const OSM_API = 'https://api.openstreetmap.org/api/0.6/relation/';
const ROUTE_RELATIONS = { MA:2174525, MB:2904254, MC:6065644, MD:2567504, ME:15866973, MF:2465891 };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function attrs(source) {
  const out = {};
  for (const m of source.matchAll(/([\w:-]+)="([^"]*)"/g)) out[m[1]] = m[2];
  return out;
}

async function fetchTrack(id, startPoint) {
  const response = await fetch(OSM_API + id + '/full', {
    headers: { accept: 'application/xml', 'user-agent': 'Metro-Porto-Tycoon/1.0 (OSM route geometry import)' }
  });
  if (!response.ok) throw new Error('OpenStreetMap relation ' + id + ': HTTP ' + response.status);
  const xml = await response.text();
  const rel = xml.match(new RegExp('<relation\\b[^>]*\\bid="' + id + '"[^>]*>([\\s\\S]*?)<\\/relation>'));
  if (!rel) throw new Error('Relation ' + id + ' missing from OSM response');

  const members = [...rel[1].matchAll(/<member\b([^>]*?)\/>/g)]
    .map(m => attrs(m[1])).filter(m => m.type === 'way');
  const nodes = new Map();
  for (const m of xml.matchAll(/<node\b([^>]*?)\/>/g)) {
    const a = attrs(m[1]);
    if (a.id && a.lat && a.lon) nodes.set(a.id, [Number(a.lat), Number(a.lon)]);
  }
  const ways = new Map();
  for (const m of xml.matchAll(/<way\b([^>]*?)>([\s\S]*?)<\/way>/g)) {
    const a = attrs(m[1]);
    if (!a.id) continue;
    const refs = [...m[2].matchAll(/<nd\b([^>]*?)\/>/g)].map(n => attrs(n[1]).ref).filter(Boolean);
    const coords = refs.map(ref => nodes.get(ref));
    if (refs.length > 1 && coords.every(Boolean)) ways.set(a.id, { refs, coords });
  }

  let remaining = members.map(m => ways.get(m.ref)).filter(Boolean);
  if (!remaining.length) throw new Error('Relation ' + id + ' has no complete track ways');
  let first = remaining.shift();
  if (haversine(startPoint, first.coords.at(-1)) < haversine(startPoint, first.coords[0])) {
    first = { refs:[...first.refs].reverse(), coords:[...first.coords].reverse() };
  }
  const refs = [...first.refs];
  const geometry = [...first.coords];

  while (remaining.length) {
    const endNode = refs.at(-1);
    let index = remaining.findIndex(w => w.refs[0] === endNode || w.refs.at(-1) === endNode);
    if (index < 0) {
      let best = { index:-1, distance:Infinity, reverse:false };
      for (let i=0;i<remaining.length;i++) {
        const w=remaining[i];
        const d0=haversine(geometry.at(-1),w.coords[0]);
        const d1=haversine(geometry.at(-1),w.coords.at(-1));
        if(d0<best.distance)best={index:i,distance:d0,reverse:false};
        if(d1<best.distance)best={index:i,distance:d1,reverse:true};
      }
      if(best.distance>25) break;
      index=best.index;
      if(best.reverse) {
        const w=remaining[index];
        remaining[index]={refs:[...w.refs].reverse(),coords:[...w.coords].reverse()};
      }
    }
    const next=remaining.splice(index,1)[0];
    const oriented=next.refs[0]===refs.at(-1)?next:{refs:[...next.refs].reverse(),coords:[...next.coords].reverse()};
    refs.push(...oriented.refs.slice(1));
    geometry.push(...oriented.coords.slice(1));
  }
  if(geometry.length<20)throw new Error('Relation '+id+' produced only '+geometry.length+' points');
  return geometry;
}

function haversine(a,b) {
  const r=Math.PI/180, dLat=(b[0]-a[0])*r, dLon=(b[1]-a[1])*r;
  const x=Math.sin(dLat/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin(dLon/2)**2;
  return 6371000*2*Math.atan2(Math.sqrt(x),Math.sqrt(1-x));
}
function project(point,a,b) {
  const r=Math.PI/180, cos=Math.cos(point[0]*r);
  const ax=(a[1]-point[1])*r*6371000*cos, ay=(a[0]-point[0])*r*6371000;
  const bx=(b[1]-point[1])*r*6371000*cos, by=(b[0]-point[0])*r*6371000;
  const dx=bx-ax,dy=by-ay,den=dx*dx+dy*dy;
  const t=den?Math.max(0,Math.min(1,-(ax*dx+ay*dy)/den)):0;
  return { distance:Math.hypot(ax+t*dx,ay+t*dy),t,point:[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t] };
}
function nearest(point,coords) {
  let best={distance:Infinity,position:0,point:null};
  for(let i=1;i<coords.length;i++){
    const p=project(point,coords[i-1],coords[i]);
    if(p.distance<best.distance)best={distance:p.distance,position:i-1+p.t,point:p.point};
  }
  return best;
}
function buildLine(line,raw,network) {
  const stations=new Map(network.stations.map(s=>[s.id,s]));
  const stopCoords=line.stops.map(x=>stations.get(x.id)).map(s=>[s.lat,s.lon]);
  const candidates=[];
  for(const reversed of [false,true]){
    const coords=reversed?[...raw].reverse():raw;
    const projections=stopCoords.map(p=>nearest(p,coords));
    if(!projections.every((p,i)=>i===0||p.position>=projections[i-1].position-0.01))continue;
    const gaps=projections.map(p=>p.distance);
    const mean=gaps.reduce((a,b)=>a+b,0)/gaps.length,max=Math.max(...gaps);
    candidates.push({coords,projections,mean,max,score:mean*2+max,reversed});
  }
  candidates.sort((a,b)=>a.score-b.score);
  const best=candidates[0];
  if(!best)throw new Error('OSM track for '+line.id+' does not follow station order');
  if(best.mean>180||best.max>500)throw new Error('OSM track for '+line.id+' is too far from stations: mean '+Math.round(best.mean)+'m, max '+Math.round(best.max)+'m');
  const first=best.projections[0],last=best.projections.at(-1),path=[first.point];
  for(let i=Math.floor(first.position)+1;i<Math.ceil(last.position);i++)if(i>0&&i<best.coords.length-1)path.push(best.coords[i]);
  path.push(last.point);
  const joined=[stopCoords[0],...path.slice(1,-1),stopCoords.at(-1)],clean=[];
  for(const p of joined){const q=[Number(p[0].toFixed(6)),Number(p[1].toFixed(6))];if(!clean.length||haversine(clean.at(-1),q)>1)clean.push(q);}
  return {geometry:clean,mean:best.mean,max:best.max,reversed:best.reversed};
}

const source=readFileSync(FILE,'utf8'),first=source.indexOf('{'),last=source.lastIndexOf('}');
if(first<0||last<=first)throw new Error('Could not parse network data');
const network=JSON.parse(source.slice(first,last+1));
for(const line of network.lines){
  const id=ROUTE_RELATIONS[line.id],start=network.stations.find(s=>s.id===line.stops[0].id);
  if(!id||!start)throw new Error('Missing OSM relation or start station for '+line.id);
  console.log('Fetching OSM track geometry for line '+line.short+' (relation '+id+')...');
  const raw=await fetchTrack(id,[start.lat,start.lon]);
  const result=buildLine(line,raw,network);
  line.geometry=result.geometry;
  console.log(line.id+': '+result.geometry.length+' points; mean station offset '+Math.round(result.mean)+'m; max '+Math.round(result.max)+'m; reversed '+result.reversed);
  await sleep(1100);
}
if(network.lines.length!==6||network.lines.some(l=>!Array.isArray(l.geometry)||l.geometry.length<20))throw new Error('Not all six lines received detailed geometry');
const output='// Station coordinates are preserved from the existing dataset. Track geometry is derived from OpenStreetMap route relations (ODbL).\\nwindow.METRO_NETWORK_DATA = '+JSON.stringify(network,null,2)+';\\n';
writeFileSync(FILE,output);
console.log('Updated six route geometries. Station records and coordinates were not changed.');
