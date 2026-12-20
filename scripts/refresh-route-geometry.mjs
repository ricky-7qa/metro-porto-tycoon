import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const FILE = 'data/metro-network.js';
const OVERPASS = [
  'https://ovp.dresel.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter'
];
const BBOX = '41.05,-8.80,41.42,-8.50';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

class MinHeap {
  constructor(){this.items=[];}
  push(item){
    const a=this.items;a.push(item);let i=a.length-1;
    while(i>0){const p=(i-1)>>1;if(a[p].cost<=item.cost)break;a[i]=a[p];i=p;}
    a[i]=item;
  }
  pop(){
    const a=this.items;if(!a.length)return null;
    const root=a[0],last=a.pop();
    if(a.length){let i=0;while(true){let l=i*2+1,r=l+1,s=i;if(l<a.length&&a[l].cost<a[s].cost)s=l;if(r<a.length&&a[r].cost<a[s].cost)s=r;if(s===i)break;a[i]=a[s];i=s;}a[i]=last;}
    return root;
  }
  get size(){return this.items.length;}
}

function haversine(a,b){
  const r=Math.PI/180,dLat=(b[0]-a[0])*r,dLon=(b[1]-a[1])*r;
  const x=Math.sin(dLat/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin(dLon/2)**2;
  return 6371000*2*Math.atan2(Math.sqrt(x),Math.sqrt(1-x));
}
function key(point){const lat=Array.isArray(point)?point[0]:point.lat;const lon=Array.isArray(point)?point[1]:point.lon;return Number(lat).toFixed(7)+','+Number(lon).toFixed(7);}

async function fetchTrackWays(){
  const query='[out:json][timeout:90];way["railway"~"^(light_rail|subway)$"]('+BBOX+');out geom;';
  let lastError;
  for(const endpoint of OVERPASS){
    try{
      console.log('Trying OSM track endpoint: '+endpoint);
      const response=await fetch(endpoint,{
        method:'POST',
        headers:{
          'content-type':'application/x-www-form-urlencoded',
          accept:'application/json',
          'user-agent':'Metro Porto Tycoon route geometry importer (GitHub repository)'
        },
        body:'data='+encodeURIComponent(query)
      });
      if(!response.ok){
        lastError=new Error('Overpass HTTP '+response.status+' from '+endpoint);
        await sleep(5000);
        continue;
      }
      const data=await response.json();
      const ways=(data.elements||[]).filter(e=>e.type==='way'&&Array.isArray(e.geometry)&&e.geometry.length>1);
      if(!ways.length){
        lastError=new Error('Overpass returned no light-rail track ways from '+endpoint);
        continue;
      }
      return ways;
    }catch(error){
      lastError=error;
      await sleep(3000);
    }
  }
  throw lastError||new Error('Could not retrieve OpenStreetMap track data');
}
function buildGraph(ways){
  const graph=new Map();
  function addNode(point){
    const k=key(point);
    if(!graph.has(k))graph.set(k,{coord:[Number(point.lat),Number(point.lon)],edges:[]});
    return k;
  }
  for(const way of ways){
    const points=way.geometry.map(p=>[p.lat,p.lon]);
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i];
      if(!Number.isFinite(a[0])||!Number.isFinite(a[1])||!Number.isFinite(b[0])||!Number.isFinite(b[1]))continue;
      const ka=addNode({lat:a[0],lon:a[1]}),kb=addNode({lat:b[0],lon:b[1]});
      if(ka===kb)continue;
      const weight=haversine(a,b);
      graph.get(ka).edges.push({to:kb,weight});
      graph.get(kb).edges.push({to:ka,weight});
    }
  }
  return graph;
}

function nearbyNodes(station,graph,limit=8,maxDistance=220){
  const point=[station.lat,station.lon],candidates=[];
  for(const [k,node] of graph){
    const distance=haversine(point,node.coord);
    if(distance<=maxDistance)candidates.push({key:k,distance,coord:node.coord});
  }
  candidates.sort((a,b)=>a.distance-b.distance);
  if(!candidates.length)throw new Error('Could not find a mapped track near station '+station.name);
  return candidates.slice(0,limit);
}

function shortestPath(graph,start,end,maxDistance=Infinity){
  const distances=new Map([[start,0]]),previous=new Map(),heap=new MinHeap(),visited=new Set();
  heap.push({key:start,cost:0});
  while(heap.size){
    const current=heap.pop();
    if(visited.has(current.key))continue;
    if(current.cost>maxDistance)return null;
    visited.add(current.key);
    if(current.key===end)break;
    const node=graph.get(current.key);
    for(const edge of node.edges){
      const next=current.cost+edge.weight;
      if(next<(distances.get(edge.to)??Infinity)&&next<=maxDistance){
        distances.set(edge.to,next);
        previous.set(edge.to,current.key);
        heap.push({key:edge.to,cost:next});
      }
    }
  }
  if(!distances.has(end))return null;
  const path=[];let cursor=end;
  while(cursor!==undefined){path.push(cursor);if(cursor===start)break;cursor=previous.get(cursor);}
  if(path.at(-1)!==start)return null;
  path.reverse();
  return {keys:path,distance:distances.get(end)};
}

function createLineGeometry(line,network,graph,nearby){
  const stations=new Map(network.stations.map(s=>[s.id,s]));
  const geometry=[];
  let totalMeters=0;
  for(let i=0;i<line.stops.length-1;i++){
    const from=stations.get(line.stops[i].id),to=stations.get(line.stops[i+1].id);
    const fromCandidates=nearby.get(from.id),toCandidates=nearby.get(to.id);
    const expected=Math.abs(line.stops[i+1].distance-line.stops[i].distance);
    const maxDistance=expected>0?expected*2.5:5000;
    let best=null;
    for(const a of fromCandidates){
      for(const b of toCandidates){
        const path=shortestPath(graph,a.key,b.key,maxDistance);
        if(!path||path.distance<Math.max(20,expected*0.45))continue;
        const distanceError=expected>0?Math.abs(path.distance-expected):path.distance;
        const score=distanceError+(a.distance+b.distance)*1.5;
        if(!best||score<best.score)best={a,b,path,score};
      }
    }
    if(!best){
      throw new Error('No plausible track path between '+from.name+' and '+to.name+' on line '+line.short+' (reference '+Math.round(expected)+'m)');
    }
    totalMeters+=best.path.distance;
    const fromPoint=[from.lat,from.lon],toPoint=[to.lat,to.lon];
    if(!geometry.length)geometry.push(fromPoint);
    if(haversine(geometry.at(-1),best.a.coord)>2)geometry.push(best.a.coord);
    for(const nodeKey of best.path.keys){
      const point=graph.get(nodeKey).coord;
      if(haversine(geometry.at(-1),point)>1)geometry.push(point);
    }
    if(haversine(geometry.at(-1),toPoint)>2)geometry.push(toPoint);
  }
  const clean=[];
  for(const point of geometry){
    const rounded=[Number(point[0].toFixed(6)),Number(point[1].toFixed(6))];
    if(!clean.length||haversine(clean.at(-1),rounded)>1)clean.push(rounded);
  }
  return {geometry:clean,totalMeters};
}
export function formatNetworkData(network){
  return '// Station coordinates are preserved from the existing dataset. Track geometry is derived from OpenStreetMap light-rail ways (ODbL).\nwindow.METRO_NETWORK_DATA = '+JSON.stringify(network,null,2)+';\n';
}

async function main(){
  const source=readFileSync(FILE,'utf8'),first=source.indexOf('{'),last=source.lastIndexOf('}');
  if(first<0||last<=first)throw new Error('Could not parse network data');
  const network=JSON.parse(source.slice(first,last+1));
  console.log('Downloading mapped Metro/light-rail track ways from OpenStreetMap...');
  const ways=await fetchTrackWays();
  console.log('Received '+ways.length+' track ways.');
  const graph=buildGraph(ways);
  console.log('Built track graph with '+graph.size+' mapped points.');
  const nearby=new Map();
  for(const station of network.stations)nearby.set(station.id,nearbyNodes(station,graph));
  for(const line of network.lines){
    console.log('Reconstructing line '+line.short+' between its existing stations...');
    const result=createLineGeometry(line,network,graph,nearby);
    line.geometry=result.geometry;
    console.log(line.id+': '+result.geometry.length+' points, '+(result.totalMeters/1000).toFixed(2)+' km; station markers unchanged.');
  }
  if(network.lines.length!==6||network.lines.some(l=>!Array.isArray(l.geometry)||l.geometry.length<20)){
    throw new Error('Not all six Metro do Porto lines received detailed geometry');
  }
  writeFileSync(FILE,formatNetworkData(network));
  console.log('Updated six route geometries. Station records and coordinates were not changed.');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  await main();
}
