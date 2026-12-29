// The other side of frame-view.js: a viewer in an iframe answers the app around it. The viewer imports this file from that app.
// `thing` is what only the viewer knows. A place is an object of the viewer with a `name` for the user and `words` for the agent:
//   spotOf(place)   {x,y,front,open,band} in pixels of the window, or null when the place is gone. `band` only for a place with a width.
//   bounds()        the edges of the thing, or null when an open comment may cover it
//   under(x,y,change)   the place at a point of the window, or null. `change` is {place,edge}: the place that the user drags there
//   open(place)     optional: the comment that is open now, or null
//   marked(marks)   optional: all comments as {place,open,sent}, such as for marks on a time line
//   look(place)     goes back to where the comment was made
//   photo(place)    a promise of {picture: ImageBitmap, spot}, with the spot as fractions
//   wheel(event)    the wheel over a pin
export default function framePage(thing){
  const origin=location.ancestorOrigins?.[0]??(document.referrer&&new URL(document.referrer).origin);
  const say=message=>parent.postMessage({annotations:1,...message},origin);
  let marks=[],told='';
  /** After each picture. It is quiet while nothing moves. */
  function drawn(){
    if(!marks.length)return;
    const spots=Object.fromEntries(marks.map(({id,place})=>[id,thing.spotOf(place)])),bounds=thing.bounds(),text=JSON.stringify([spots,bounds]);
    if(text===told)return;
    told=text;
    say({type:'moved',spots,bounds});
  }
  addEventListener('message',async({source,origin:from,data})=>{
    if(source!==parent||from!==origin||data?.annotations!==1)return;
    const answer=value=>say({type:'answer',call:data.call,value});
    if(data.type==='follow'){marks=data.marks;told='';thing.marked?.(marks);thing.open?.(marks.find(({open})=>open)?.place??null);drawn()}
    else if(data.type==='look')thing.look(data.place);
    else if(data.type==='wheel')thing.wheel(new WheelEvent('wheel',{...data.wheel,bubbles:true,cancelable:true}));
    else if(data.type==='hit')answer(thing.under(data.x,data.y,data.change));
    else if(data.type==='photo')answer(await thing.photo(data.place).catch(error=>{console.error(error);return null}));
  });
  // The band under a point: a line, else the narrowest.
  function marked(x,y){
    const wide=({band})=>band.moment?0:band.right-band.left;
    return marks.map(({id,place})=>({id,band:thing.spotOf(place)?.band})).filter(({band})=>band&&y>=band.top&&y<=band.bottom
      &&(band.moment?Math.abs(x-band.left)<=5:x>=band.left&&x<=band.right)).sort((a,b)=>wide(a)-wide(b))[0]?.id;
  }
  // From now on the viewer itself tells the user what it waits for, or why it shows nothing.
  say({type:'here'});
  return {
    ready:()=>say({type:'ready'}),
    /** The user turns or moves the thing. */
    turned:()=>say({type:'turned'}),
    drawn,
    click:(x,y)=>say({type:'click',place:thing.under(x,y),mark:marked(x,y)}),
    /** Closes an open comment, such as when its place goes out of the view. */
    close:()=>say({type:'click',place:null}),
    /** The user drew this place, or named it with a key. */
    draw:place=>say({type:'click',place,drawn:true})
  };
}
