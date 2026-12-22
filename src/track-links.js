// Link only fragments that the user has identified as the same animal.
// Simultaneous detections cannot be safely merged.
export function mergeTracks(rows,ids){
  const selected=new Set(ids.filter(Number.isFinite));
  if(selected.size<2)throw Error('Selecciona al menos dos trayectorias.');
  const present=new Set();
  for(const row of rows){
    const matches=(row.dogs||[]).filter(d=>selected.has(d.trackId));
    if(matches.length>1)throw Error('Estas trayectorias aparecen a la vez. Revisa cuáles pertenecen al mismo perro.');
    for(const d of matches)present.add(d.trackId);
  }
  if(present.size!==selected.size)throw Error('Alguna trayectoria ya no está disponible.');
  const target=Math.min(...selected);
  return {target,rows:rows.map(r=>({...r,dogs:(r.dogs||[]).map(d=>selected.has(d.trackId)
    ?{...d,trackId:target,originalTrackId:d.originalTrackId??d.trackId}:d)}))};
}
export function restoreTracks(rows){
  return rows.map(r=>({...r,dogs:(r.dogs||[]).map(d=>{
    if(d.originalTrackId==null)return d;
    const {originalTrackId,...rest}=d;return {...rest,trackId:originalTrackId};
  })}));
}
