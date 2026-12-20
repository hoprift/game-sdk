// The host owns state. Every button, including inventory items, emits a local
// intent for the host to validate. No markup or script is loaded from state.
export function gameUI(root,{theme={},hud=[],menus={},onAction=()=>{},onMenu=()=>{}}={}){
  const doc=root.ownerDocument
  const view=doc.defaultView
  const create=(tag,parent,text)=>{
    const node=doc.createElement(tag)
    if(text!=null)node.textContent=text
    parent.append(node)
    return node
  }
  const layer=create('div',root)
  const shadow=layer.attachShadow({mode:'open'})
  create('style',shadow,`
    :host{position:absolute;inset:0;pointer-events:none;color:var(--ink,#fff);font:500 1rem/1.35 system-ui}
    [hidden]{display:none!important}
    aside{display:flex;flex-wrap:wrap;gap:.5em;position:absolute;inset:1em 1em auto}
    label,dialog{background:var(--surface,#142339);color:inherit;border:1px solid #ffffff38;border-radius:.75em}
    label{display:grid;gap:.2em;padding:.6em 1em}
    span{opacity:.8;font-size:.85em}
    progress{accent-color:var(--accent,#4de1aa);max-width:38vw}
    dialog{padding:1.25em;max-height:80dvh;width:min(23em,80vw);pointer-events:auto}
    dialog::backdrop{background:#071019aa}
    h2{margin:0 0 .75em}
    section{display:grid;gap:.5em}
    button{border:0;border-radius:.5em;padding:.7em 1em;min-height:44px;background:#ffffff20;color:inherit;font:inherit;cursor:pointer}
    button:focus-visible,button:hover{outline:2px solid var(--accent,#4de1aa)}
    button:disabled{opacity:.5;cursor:default}
  `)
  for(const name of ['ink','surface','accent'])if(theme[name])layer.style.setProperty('--'+name,theme[name])
  const strip=create('aside',shadow)
  const fields=hud.map(({key,label,max,format})=>{
    const row=create('label',strip)
    create('span',row,label)
    const el=create(max?'progress':'output',row)
    if(max)el.max=max
    return state=>{
      const value=state[key]
      row.hidden=value==null
      if(row.hidden)return
      if(max){
        if(!Number.isFinite(value))throw Error('Invalid HUD meter '+key)
        if(el.value!==value)el.value=value
      }else{
        const text=String(format?format(value):value)
        if(el.textContent!==text)el.textContent=text
      }
    }
  })
  const panel=create('dialog',shadow)
  const title=create('h2',panel)
  title.id='title'
  panel.setAttribute('aria-labelledby','title')
  const actions=create('section',panel)
  let active=null,disposed=false,state={},lastButtons='',frame,held=[]
  function refresh(){
    if(active===null)return
    const menu=menus[active]
    const buttons=typeof menu.items==='function'?menu.items(state):menu.items
    const key=JSON.stringify(buttons)
    if(key===lastButtons)return
    lastButtons=key
    const index=[...actions.children].indexOf(shadow.activeElement)
    actions.replaceChildren()
    for(const entry of buttons){
      const node=create('button',actions,entry.label)
      node.type='button'
      node.disabled=!!entry.disabled
      node.onclick=()=>{
        if(entry.next!==undefined)open(entry.next)
        if(entry.action!==undefined)onAction(entry.action,entry.value)
      }
    }
    const selected=actions.children[index]
    if(panel.open)(selected&&!selected.disabled?selected:actions.querySelector('button:enabled'))?.focus()
  }
  function navigate(delta){
    const choices=[...actions.querySelectorAll('button:enabled')]
    if(!choices.length)return
    const i=choices.indexOf(shadow.activeElement)
    choices[(i<0?0:(i+delta+choices.length)%choices.length)].focus()
  }
  function pad(){
    if(!panel.open||disposed)return
    frame=view.requestAnimationFrame(pad)
    if(!doc.hasFocus())return
    const buttons=view.navigator.getGamepads?.().find(p=>p?.mapping==='standard')?.buttons
    const next=[12,13,0,1].map(i=>!!buttons?.[i]?.pressed)
    const pressed=next.findIndex((down,i)=>down&&!held[i])
    held=next
    if(pressed<0)return
    if(pressed<2)navigate(pressed===0?-1:1)
    else if(pressed===2)shadow.activeElement?.click()
    else open(null)
  }
  panel.onkeydown=e=>{
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault()
      navigate(e.key==='ArrowDown'?1:-1)
    }
  }
  panel.oncancel=e=>{e.preventDefault();open(null)}
  function open(id){
    if(disposed)throw Error('Disposed game UI')
    if(id!==null&&!Object.hasOwn(menus,id))throw Error('Unknown menu '+id)
    if(active===id)return
    active=id
    if(id===null){
      view.cancelAnimationFrame(frame)
      panel.close()
    }else{
      title.textContent=menus[id].title
      lastButtons=''
      refresh()
      if(!panel.open){
        panel.showModal()
        held=[true,true,true,true]
        pad()
      }
    }
    onMenu(id)
  }
  return {
    open,
    get active(){return active},
    update(next){
      if(disposed)return
      state=next
      for(const field of fields)field(state)
      refresh()
    },
    dispose(){
      if(disposed)return
      disposed=true
      view.cancelAnimationFrame(frame)
      panel.close()
      layer.remove()
    }
  }
}
