export interface MenuItem {
  label:string
  disabled?:boolean
  next?:string|null
  action?:string
  value?:string|number
}
export function gameUI<S=Record<string,unknown>>(root:HTMLElement,options?:{
  theme?:{ink?:string;surface?:string;accent?:string}
  hud?:ReadonlyArray<{key:keyof S & string;label:string;max?:number;format?:(value:S[keyof S])=>string}>
  menus?:Record<string,{title:string;items:readonly MenuItem[]|((state:S)=>readonly MenuItem[])}>
  onAction?(action:string,value?:string|number):void
  onMenu?(menu:string|null):void
}):{readonly active:string|null;open(id:string|null):void;update(state:S):void;dispose():void}
