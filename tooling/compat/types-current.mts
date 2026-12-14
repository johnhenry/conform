// Capabilities newer than the first release, checked on their own so an older release reports `unsupported` instead of a failure.
import {createLayout} from '@johnhenry/constrain';
const layout=createLayout({bounds:{width:100,height:100},objects:{a:{x:0,y:0,width:10,height:10}}});
// the previous value is the second argument of a listener
layout.subscribe((values,previous)=>{const width:number=values.a.width;const before:number=previous.a.width;void [width,before];});
layout.subscribe('a.width',(value,previous)=>{const w:number|undefined=value;const p:number|undefined=previous;void [w,p];});
