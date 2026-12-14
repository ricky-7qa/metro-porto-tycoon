const networkData = window.METRO_NETWORK_DATA;
const lineColors = Object.fromEntries(networkData.lines.map(l=>[l.id,l.color]));
const lineA = networkData.lines.find(l=>l.id==='MA');
const lineAStops = lineA.stops.map(s=>networkData.stations.find(x=>x.id===s.id)).filter(Boolean);
const lineAIndex = new Map(lineAStops.map((s,i)=>[s.id,i]));
const map=L.map('map',{zoomControl:false,preferCanvas:true}).setView([41.18,-8.63],10);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{subdomains:['a','b','c'],maxZoom:19,crossOrigin:true,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Metro do Porto GTFS'}).addTo(map);
function decodePolyline(str){
 let index=0,lat=0,lng=0,coords=[];
 while(index<str.length){
  let b,shift=0,result=0;
  do{b=str.charCodeAt(index++)-63;result|=(b&31)<<shift;shift+=5}while(b>=32);
  lat+=((result&1)?~(result>>1):(result>>1));
  shift=0;result=0;
  do{b=str.charCodeAt(index++)-63;result|=(b&31)<<shift;shift+=5}while(b>=32);
  lng+=((result&1)?~(result>>1):(result>>1));
  coords.push([lat/1e5,lng/1e5]);
 }
 return coords;
}
const saved=JSON.parse(localStorage.getItem('mptRealMapSaveV2')||'null');
let state=saved&&saved.version===2?saved:{version:2,unlocked:1,money:5000,passengers:0,connected:[]};
state.unlocked=Math.max(1,Math.min(lineAStops.length,Number(state.unlocked)||1));
let markersById={},selected=null,routeLayers=[];
const moneyEl=document.getElementById('money'),countEl=document.getElementById('count'),passEl=document.getElementById('passengers');
const fmt=n=>'€'+Math.floor(n).toLocaleString('en-GB');
function toast(s){const el=document.getElementById('toast');el.textContent=s;el.style.display='block';clearTimeout(window.toastTimer);window.toastTimer=setTimeout(()=>el.style.display='none',2300)}
function save(){localStorage.setItem('mptRealMapSaveV2',JSON.stringify(state));render()}
function fitNetwork(){
 const pts=networkData.stations.map(s=>[s.lat,s.lon]);
 const bounds=L.latLngBounds(pts);
 map.fitBounds(bounds,{paddingTopLeft:[24,90],paddingBottomRight:[24,175],maxZoom:10.8});
}
function styleForStation(s){
 const idx=lineAIndex.get(s.id);
 if(idx!==undefined&&idx<state.unlocked)return {radius:idx===0?7:5,color:'#fff',weight:2,fillColor:'#20a879',fillOpacity:1};
 if(idx!==undefined&&idx===state.unlocked)return {radius:6,color:'#fff',weight:2,fillColor:'#ffb84d',fillOpacity:1};
 if(s.routes.length>1)return {radius:6,color:'#203b4d',weight:2.5,fillColor:'#fff',fillOpacity:1};
 return {radius:4.5,color:'#fff',weight:1.8,fillColor:lineColors[s.routes[0]]||'#718394',fillOpacity:1};
}
function refreshMarkers(){
 networkData.stations.forEach(s=>{const m=markersById[s.id];if(m)m.setStyle(styleForStation(s));});
}
function choose(id){
 const s=networkData.stations.find(x=>x.id===id);if(!s)return;
 const idx=lineAIndex.get(id);
 if(idx===undefined){toast(s.name+' · Line '+s.routes.map(x=>x.replace('M','')).join(', '));return}
 if(idx<state.unlocked){toast(s.name+' is already connected.');return}
 if(idx!==state.unlocked){toast('Build Line A in station order.');return}
 selected=id;
 document.getElementById('buildCard').style.display='block'; document.getElementById('heading').textContent='Connect '+s.name;
 document.getElementById('message').textContent='Build the next section of Line A. Construction cost: '+fmt(250);
 document.getElementById('connect').disabled=false;
 document.getElementById('connect').textContent='Build · €250';
 markersById[id].openTooltip();
}
function pointAtShapeDistance(coords,distances,target){
 if(target<=distances[0])return coords[0];
 for(let i=1;i<distances.length;i++){
  if(target<=distances[i]){
   const span=distances[i]-distances[i-1];
   const ratio=span?(target-distances[i-1])/span:0;
   return [
    coords[i-1][0]+(coords[i][0]-coords[i-1][0])*ratio,
    coords[i-1][1]+(coords[i][1]-coords[i-1][1])*ratio
   ];
  }
 }
 return coords[coords.length-1];
}
function routeCoordinates(line){
 // Prefer the detailed OSM track geometry. Keep the existing encoded shape
 // as a fallback so the map still works if a line has no imported geometry.
 if(Array.isArray(line.geometry)&&line.geometry.length>1){
  return line.geometry;
 }
 const coords=decodePolyline(line.poly);
 const distances=line.shapeDist;
 const start=line.stops[0].distance;
 const end=line.stops[line.stops.length-1].distance;
 if(!Array.isArray(distances)||distances.length!==coords.length)return coords;
 const clipped=[pointAtShapeDistance(coords,distances,start)];
 for(let i=0;i<coords.length;i++){
  if(distances[i]>start&&distances[i]<end)clipped.push(coords[i]);
 }
 clipped.push(pointAtShapeDistance(coords,distances,end));
 return clipped;
}
function drawNetwork(){
 map.createPane('routeCasingPane');
 map.getPane('routeCasingPane').style.zIndex=410;
 map.createPane('routeStrokePane');
 map.getPane('routeStrokePane').style.zIndex=420;
 const routes=networkData.lines.map(l=>{
  const coords=routeCoordinates(l);
  const casing=L.polyline(coords,{pane:'routeCasingPane',color:'#fff',weight:7,opacity:.96,lineCap:'round',lineJoin:'round',smoothFactor:.5});
  const layer=L.polyline(coords,{pane:'routeStrokePane',color:l.color,weight:3.4,opacity:.98,lineCap:'round',lineJoin:'round',smoothFactor:.5});
  return {id:l.id,layer,casing};
 });
 routes.forEach(route=>route.casing.addTo(map));
 routes.forEach(route=>route.layer.addTo(map));
 routeLayers.push(...routes);
 networkData.stations.forEach(s=>{
  const m=L.circleMarker([s.lat,s.lon],styleForStation(s)).addTo(map);
  const lineNames=s.routes.map(id=>id.replace('M','')).join(' · ');
  m.bindTooltip(s.name+' · Line '+lineNames,{permanent:true,direction:'top',offset:[0,-8],className:'station-label'});
  m.on('click',()=>choose(s.id));
  markersById[s.id]=m;
 });
 function updateStationLabels(){
  const show=map.getZoom()>=13;
  Object.values(markersById).forEach(marker=>{
   if(show){if(!marker.isTooltipOpen())marker.openTooltip();}
   else if(marker.isTooltipOpen())marker.closeTooltip();
  });
 }
 map.on('zoomend',updateStationLabels);
 updateStationLabels();
}
function render(){
 moneyEl.textContent=fmt(state.money);
 countEl.textContent=state.unlocked;
 passEl.textContent=state.passengers.toLocaleString('en-GB');
 refreshMarkers();
 if(state.unlocked>=lineAStops.length){
  document.getElementById('heading').textContent='Line A complete!';
  document.getElementById('message').textContent='You connected the full real route from Senhor de Matosinhos to Estádio do Dragão.';
  document.getElementById('connect').disabled=true;
 }
}
document.getElementById('connect').onclick=()=>{
 if(!selected)return;
 if(state.money<250){toast('Not enough money.');return}
 state.money-=250;
 state.connected.push(selected);
 state.unlocked++;
 state.passengers+=Math.floor(10+Math.random()*16);
 selected=null;
 document.getElementById('connect').disabled=true;
 document.getElementById('connect').textContent='Connect next';
 document.getElementById('heading').textContent='Connection built!';
 document.getElementById('message').textContent='Your line has expanded. Select the next highlighted station.';
 save();
 toast('New station connected!');
};
document.getElementById('zoomIn').onclick=()=>map.zoomIn();
document.getElementById('zoomOut').onclick=()=>map.zoomOut();
document.getElementById('reset').onclick=fitNetwork;
document.getElementById('lineLegend').innerHTML=networkData.lines.map(l=>'<span><i style="background:'+l.color+'"></i>'+l.short+'</span>').join('');
drawNetwork();
render();
fitNetwork();
document.getElementById('lineLegend').innerHTML=networkData.lines.map(l=>'<button class="line-btn" data-line="'+l.id+'"><i class="line-dot" style="background:'+l.color+'"></i><span><b>Line '+l.short+'</b><small>'+l.name+'</small></span></button>').join('');
 document.getElementById('lineLegend').addEventListener('click',e=>{const b=e.target.closest('[data-line]');if(!b)return;const id=b.dataset.line;const item=routeLayers.find(x=>x.id===id);if(!item)return;const visible=map.hasLayer(item.layer);if(visible){map.removeLayer(item.layer);map.removeLayer(item.casing);b.classList.add('off')}else{item.casing.addTo(map);item.layer.addTo(map);b.classList.remove('off')}});
document.getElementById('lineLegend').addEventListener('click',e=>{const b=e.target.closest('[data-line]');if(!b)return;const id=b.dataset.line;const item=routeLayers.find(x=>x.id===id);if(!item)return;if(map.hasLayer(item.layer)){map.removeLayer(item.layer);b.classList.add('off')}else{item.layer.addTo(map);b.classList.remove('off')}});
document.getElementById('closeBuild').onclick=()=>{document.getElementById('buildCard').style.display='none';selected=null;document.getElementById('connect').disabled=true};
document.getElementById('connect').addEventListener('click',()=>{document.getElementById('buildCard').style.display='none'});
document.getElementById('mainNav').addEventListener('click',e=>{const b=e.target.closest('[data-tab]');if(!b)return;document.querySelectorAll('#mainNav button').forEach(x=>x.classList.toggle('active',x===b));const tab=b.dataset.tab;if(tab==='map')fitNetwork();else if(tab==='lines')toast('Use the Metro Lines panel to show or hide routes.');else toast('This management feature is coming in a future update.')});