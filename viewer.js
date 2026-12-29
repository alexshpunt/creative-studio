// A file in its viewer: the page of the viewer in a frame, and the comments of Circus at places of the thing.
// The viewer answers with frame-page.js of common-ui.
const WAIT = 15000; // ms

/** The picture of a comment for the agent. The comment keeps it, so the agent gets it also when no view shows the file. */
export const pictureOf = ({anchor:{picture,number}}, file) => picture && {name:`${file.name} ${number}.png`,url:picture};

/** need(run): asks for the viewer of the work, see needViewer() in window.js. show(): makes the view visible. isShown(): whether the user sees it. into: where the comments go, by default into the message. review: the comments of the file in Files, see addFileKind() of Circus. Without it the view has comments of its own. */
export function createView({comments,kit},file,{need,show,isShown,into,review}) {
  const root = document.createElement('section'),stage = document.createElement('div'),frame = document.createElement('iframe');
  root.className = 'studio-view';
  stage.className = 'studio-stage';
  Object.assign(frame,{title:file.name,allow:'autoplay'});
  stage.append(frame);
  root.append(stage);

  let address,wait,spots = {},bounds,isReady = false,fresh,waits = false,still = false,sought;
  const say = message => {if (isReady) frame.contentWindow.postMessage({annotations:1,...message},address)};
  const doc = review?.doc ?? {name:file.path,label:file.name,page:stage,answer:false};
  // The places that the viewer makes a picture of now, or made one of.
  const asked = new Set(),keyOf = place => JSON.stringify(place);
  const places = {
    // A note of Circus has a `place` of its own, so the place of the viewer has another name.
    of:({inViewer,number,picture}) => ({place:inViewer,number,picture}),
    words:({inViewer}) => inViewer.words ?? inViewer.name,
    // Each comment has a picture of its own, because each can be on another moment or another side.
    facts:({inViewer,number}) => ({about:inViewer.words ?? inViewer.name,still:String(number)}),
    picture:([mark]) => pictureOf(mark,file),
    find:mark => mark.anchor?.place ? Object.assign(noteAt(mark.anchor.place,mark.anchor.number),{mark,picture:mark.anchor.picture,text:mark.sent ? '' : mark.comment}) : null,
    reach:({inViewer}) => say({type:'look',place:inViewer}),
    bring() {},
    holds:element => element === frame
  };
  if (!review) doc.places = places;
  const content = !review && comments.addContent({root,stage,takesText:false,canPick:() => false,current:() => doc,isShown,open:show,repaint:paint,changed:adopt,...into && {into}});
  const {annotations,isOn,close,refresh,place:follow,isActive,show:open,documents} = review ?? content.review;
  const own = () => annotations.filter(note => note.doc === doc);
  /** Sets the pins of the comments that another view or an earlier start made. Files does this for its own. */
  function adopt() {
    if (review) return;
    for (const mark of documents.entries()) {
      if (mark.artifact !== doc.name || own().some(note => note.mark === mark)) continue;
      const note = places.find(mark);
      if (note) annotations.push(note);
    }
    refresh();
  }
  const all = () => [...new Set([...own(),...fresh && (isActive(fresh.target) || waits) ? [fresh] : []])];

  function around(note,writing) {
    const anchor = note.target.getBoundingClientRect(),area = stage.getBoundingClientRect(),room = 150;
    const thing = bounds && {left:anchor.left,right:anchor.right,top:area.top + bounds.top,bottom:area.top + bounds.bottom};
    still = false;
    if (writing && thing && (thing.top - area.top > room || area.bottom - thing.bottom > room))
      return {anchor,whole:thing,own:[thing],others:[],side:thing.top - area.top > room ? 'above' : 'below'};
    return {anchor,side:'above',own:[anchor],others:all().filter(each => each !== note).map(each => each.target.getBoundingClientRect())};
  }
  function noteAt(place,number = Math.max(0,...own().map(note => note.number)) + 1) {
    const target = document.createElement('button');
    Object.assign(target,{className:'picture-pin',textContent:number});
    const note = {doc,pin:true,when:'',target,number,inViewer:place,id:crypto.randomUUID(),quote:place.name,scope:'Comment ' + number,passage:doc.name + ' · ' + number,
      messages:[],text:'',around:writing => around(note,writing)};
    target.onclick = () => open(note);
    target.onkeydown = event => {
      if (note.mark?.sent || !['Delete','Backspace'].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      close();
      if (note.mark) documents.remove(note.mark);
      const at = annotations.indexOf(note);
      if (at >= 0) annotations.splice(at,1);
      refresh();
    };
    target.onwheel = ({deltaX,deltaY,deltaMode,clientX,clientY,ctrlKey}) => {
      const box = frame.getBoundingClientRect();
      say({type:'wheel',wheel:{deltaX,deltaY,deltaMode,ctrlKey,clientX:clientX - box.left,clientY:clientY - box.top}});
    };
    return note;
  }
  function put(note) {
    const spot = spots[note.id],{target} = note;
    target.style.visibility = spot && spot.front !== false ? '' : 'hidden';
    if (!spot) return;
    target.style.left = (spot.x ?? spot.band?.left) + 'px';
    target.style.top = (spot.y ?? spot.band?.top) + 'px';
    target.classList.toggle('behind',spot.open === false);
  }
  function takePhoto({inViewer:place,mark,picture}) {
    const key = keyOf(place);
    if (!isReady || mark?.sent || picture || asked.has(key)) return;
    asked.add(key);
    say({type:'photo',place,call:key});
  }
  function keepPhoto(key, photo) {
    // A hidden viewer has no picture. The next paint asks again.
    if (!photo) return asked.delete(key);
    for (const note of all()) if (!note.picture && keyOf(note.inViewer) === key) {
      note.picture = kit.markedPicture(photo.picture,photo.spot ? [{anchor:{number:note.number,...photo.spot}}] : []);
      // The user can be faster than the viewer.
      if (note.mark) note.mark.anchor.picture = note.picture;
    }
  }
  function paint() {
    const shown = all();
    for (const pin of stage.querySelectorAll('.picture-pin')) if (!shown.some(({target}) => target === pin)) pin.remove();
    for (const note of shown) {
      if (!note.target.isConnected) stage.append(note.target);
      note.target.classList.toggle('sent',!!note.mark?.sent);
      note.target.title = note.mark?.comment || note.text || note.quote;
      put(note);
      takePhoto(note);
    }
    say({type:'follow',marks:shown.map(note => ({id:note.id,place:note.inViewer,open:isActive(note.target),sent:!!note.mark?.sent}))});
  }
  function click({place,mark}) {
    const known = all().find(({id}) => id === mark);
    if (known) return open(known);
    // A click beside an open comment only closes it. Circus does not see the clicks in the frame.
    if (!isOn() || !place || all().some(({target}) => isActive(target))) return close();
    fresh = noteAt(place);
    // The window of the comment needs the place of the pin, and the viewer tells it.
    waits = true;
    paint();
  }
  function hear({source,origin,data}) {
    if (source !== frame.contentWindow || origin !== address || data?.annotations !== 1) return;
    // The viewer is there. From now on it tells the user itself what is wrong.
    clearTimeout(wait);
    fault.remove();
    if (data.type === 'ready') {
      isReady = true;
      if (review) paint();
      else adopt();
    } else if (data.type === 'click') click(data);
    else if (data.type === 'answer') keepPhoto(data.call,data.value);
    else if (data.type === 'turned') still = !!document.querySelector('.review-thread.wide:popover-open');
    else if (data.type === 'moved') {
      ({spots,bounds} = data);
      const shown = all();
      shown.forEach(put);
      if (waits && spots[fresh.id]) {
        waits = false;
        open(fresh);
        return;
      }
      if (sought) {
        content.notes.reveal(sought);
        sought = undefined;
        return;
      }
      if (!still && shown.some(({target}) => isActive(target))) follow();
    }
  }
  window.addEventListener('message',hear);
  const fault = document.createElement('div');
  fault.className = 'card-empty';
  function complain(text) {
    fault.textContent = text;
    stage.append(fault);
  }
  const leave = need((found, error) => {
    clearTimeout(wait);
    isReady = false;
    address = found;
    if (error) return complain('The viewer did not start: ' + error.message);
    fault.remove();
    frame.src = `${address}/?studio=light&parts=here#${encodeURIComponent(file.name)}`;
    wait = setTimeout(() => complain('The viewer does not answer.'),WAIT);
  });
  window.addEventListener('pagehide',leave);
  const notes = content && {...content.notes,reveal(mark) {
    // The window of the comment needs the place of the pin, and the viewer tells it.
    if (isReady) content.notes.reveal(mark);
    else sought = mark;
  }};
  // Then a change of the message reaches the pins, such as when it is sent.
  if (content && !into) comments.addTab({root,notes});
  return {root,places,paint,adopt,notes,shown() {
    content?.show();
    adopt();
  },remove() {
    window.removeEventListener('message',hear);
    window.removeEventListener('pagehide',leave);
    leave();
    // Circus still repaints the comments of a tab that is gone.
    isReady = false;
    clearTimeout(wait);
    content?.remove();
    if (content) annotations.length = 0;
    root.remove();
  }};
}
