import ts from 'typescript';
import {typeGroups} from './type-guide.mjs';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const root=new URL('../',import.meta.url);
const manifest=JSON.parse(readFileSync(new URL('package.json',root)));
const entries=Object.entries(manifest.exports).map(([path,entry])=>({
 name:manifest.name+path.slice(1), file:fileURLToPath(new URL(entry.types,root))
}));

/** Resolve the same declaration entry points as a NodeNext consumer.
 * @example typeReference().rows('model.edit')
 */
const build=()=>{
 const program=ts.createProgram(entries.map(entry=>entry.file),{
  target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.NodeNext,strict:true,types:[]
 });
 const checker=program.getTypeChecker();
 const notes=new Map(typeGroups.flatMap(([group,items])=>
  Object.entries(items).map(([key,[title,description,...methods]])=>[key,{group,title,description,methods}])
 ));
 const printer=ts.createPrinter({removeComments:true});
 const exportsByPackage=new Map(),members=new Map(),definitions=new Map();
 for(const {name,file} of entries){
  const source=program.getSourceFile(file);
  const symbols=checker.getExportsOfModule(checker.getSymbolAtLocation(source));
  const names=[];
  for(const symbol of symbols){
   if(symbol.flags&ts.SymbolFlags.Value){
    names.push(symbol.name);
    members.set(symbol.name,checker.getTypeOfSymbolAtLocation(symbol,source));
   }
   if(symbol.flags&ts.SymbolFlags.Type)members.set(symbol.name,checker.getDeclaredTypeOfSymbol(symbol));
  }
  exportsByPackage.set(name,names.sort());
  for(const node of source.statements){
   if(!ts.isInterfaceDeclaration(node)&&!ts.isTypeAliasDeclaration(node))continue;
   const key=node.name.text;
   const guide=notes.get(key);
   if(!guide)throw new Error('Missing type guide for '+key);
   const existing=definitions.get(key);
   if(existing&&existing.file!==file)throw new Error('Ambiguous type anchor for '+key);
   const packages=existing?.packages??[];
   if(symbols.some(symbol=>symbol.name===key&&(symbol.flags&ts.SymbolFlags.Type)))packages.push(name);
   // Private unique-symbol keys enforce identity in TypeScript. They are
   // not public fields. Keep real protocol methods such as Symbol.dispose.
   const opaque=ts.isInterfaceDeclaration(node)&&node.members.some(member=>{
    if(!member.name||!ts.isComputedPropertyName(member.name))return false;
    const key=member.name.expression;
    return ts.isIdentifier(key)&&Boolean(checker.getTypeAtLocation(key).flags&ts.TypeFlags.UniqueESSymbol);
   });
   const shape=opaque||!packages.length?'':printer.printNode(ts.EmitHint.Unspecified,node,source).replace(/^export /,'');
   definitions.set(key,{...guide,file,packages,opaque,shape});
  }
 }
 for(const key of notes.keys())if(!definitions.has(key))throw new Error('Stale type guide for '+key);
 const flags=ts.TypeFormatFlags.NoTruncation|ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope;
 const lookup=(owner,property,label)=>{
  const object=members.get(owner);
  const symbol=property==='[Symbol.dispose]'?object.getProperties().find(s=>s.name.startsWith('__@dispose')):property&&object.getProperty(property);
  const location=symbol?.valueDeclaration??symbol?.declarations?.[0]??program.getSourceFile(entries[0].file);
  const type=property?(symbol&&checker.getTypeOfSymbolAtLocation(symbol,location)):object;
  if(!type)throw new Error('Missing declaration for '+owner+'.'+property);
  const signatures=type.getCallSignatures();
  if(!signatures.length)return [label+': '+checker.typeToString(type,location,flags)];
  return signatures.map(sig=>label+checker.signatureToString(sig,sig.getDeclaration(),flags));
 };
 const rows=name=>{
  if(name==='runner[Symbol.dispose]')return lookup('Runner','[Symbol.dispose]',name);
  const [owner,prop]=name.split('.');
  if(!prop)return lookup(owner,null,name);
  const properties=name==='layout.state'?['values','snapshot','canUndo','canRedo']:prop.split(' / ');
  const classes={
   model:['ScalarModel','Layout','Palette'],layout:['Layout'],palette:['Palette'],
   gesture:['Gesture'],runner:['Runner'],expression:['Expression','NonlinearExpression']
  };
  return properties.flatMap(property=>{
   if(owner==='model'&&members.get('Lifecycle').getProperty(property))return lookup('Lifecycle',property,'model.'+property);
   const candidates=classes[owner]??[owner];
   const seen=new Set();
   return candidates.flatMap(cls=>{
    if(!members.get(cls).getProperty(property))return [];
    const prefix=owner==='model'?({ScalarModel:'model',Layout:'layout',Palette:'palette'})[cls]:owner;
    const label=(owner==='expression'&&cls==='NonlinearExpression'?'nonlinearExpression':prefix)+'.'+property;
    return lookup(cls,property,label).filter(row=>{
     const signature=row.slice(label.length);
     if(seen.has(signature))return false;
     seen.add(signature);
     return true;
    });
   });
  });
 };
 return {rows,definitions,exportsByPackage};
};
let cache;
export const typeReference=()=>cache??=build();
