/// <reference lib="esnext.disposable" />
import type {FailureCategory,FailureCode,SnapshotFailureReason,NonlinearSolver,Layout,ScalarModel,Palette,RuleGroup,NonlinearExpression,NumericValues} from './index.mjs';
import type {Command,State,PortableRule,ScratchModel} from './core.mjs';

/** What a form control for a field is: a choice among targets, a number, free text, a choice among rule IDs, rules or commands to compose, or one fixed option. */
export type FieldKind='target'|'number'|'text'|'choice'|'rule-ids'|'rules'|'commands';
/** One option of a field. `current` and `min`/`max` describe a value target; `paused` marks a paused rule; `terms` is what a property of a `rules` field stands for (an edge is its x plus its width), so a host can build rules from names. */
export interface FieldChoice {value:string|number;label:string;current?:number;min?:number;max?:number;paused?:boolean;terms?:Record<string,number>}
/** One input of a command or preset. `choices` are listed when the state offers a fixed set. */
export interface FieldDescription {name:string;label:string;kind:FieldKind;required:boolean;multiple?:boolean;choices?:FieldChoice[];default?:number|string;min?:number;max?:number;integer?:true}
/** Whether a command can be used now; a disabled one says why. */
export type Availability={availability:'available'}|{availability:'disabled';disabledReason:string};
/** A command a state supports. `validation: 'static'` commands cannot be refused by the model once they are well formed; `'simulation'` commands can still be refused or adjusted by it. `checkCommand` and `reduce` are the checks. */
export type CommandDescription={type:Command['type'];title:string;description:string;validation:'static'|'simulation';fields:FieldDescription[]}&Availability;
/** An action a control offers on a preset instance. */
/** `apply` is available under `instance` (the preset's own name, or the next free one when that is taken, with `collision: true`). */
export type PresetActions=Record<'replace'|'reset'|'remove',Availability>&{apply:Availability&{instance:string;collision?:true}};
/** The instances of a preset currently installed. */
export interface PresetInstance {instance:string;ruleIds:string[];paused:boolean}
export interface PresetDescription {id:string;title:string;description?:string;fields:FieldDescription[];instances:PresetInstance[];actions:PresetActions}
export type CommandFailure={ok:false;outcome:'rejected';reason:FailureCode|SnapshotFailureReason;category:FailureCategory;message:string;detail?:Record<string,unknown>};
export interface DescribeOptions {presets?:readonly Preset[];solver?:NonlinearSolver}
/** Describe every command a state supports with its fields, choices and availability, read from the state without a solver. Presets are described when given.
 * @example const {commands}=describeCommands(state);
 */
export const describeCommands:(state:State,options?:DescribeOptions)=>{ok:true;commands:CommandDescription[];presets?:PresetDescription[]}|CommandFailure;

/** A preset parameter: a number with optional bounds, a choice, a target (an object, color or path of the state) or short text. */
export interface PresetParameter {name:string;label?:string;kind:'number'|'choice'|'target'|'text';default?:number|string;min?:number;max?:number;integer?:boolean;choices?:ReadonlyArray<string|{value:string;label?:string}>;required?:boolean}
export interface PresetSpec<P extends object=Record<string,number|string>,M=ScratchModel> {id:string;title:string;description?:string;parameters?:readonly PresetParameter[];build:(model:M,params:P)=>RuleGroup}
/** A defined preset. Frozen. */
export interface Preset {readonly id:string;readonly title:string;readonly description?:string;readonly parameters:readonly PresetParameter[];readonly build:(model:never,params:never)=>RuleGroup}
/** Define a named, parameterized preset composed from recipes.
 * @example const row=definePreset({id:'row',title:'Row',parameters:[{name:'gap',kind:'number',default:16,min:0}],build:(m:Layout,{gap})=>rightOf(m.object('b'),m.object('a'),{gap})});
 */
export const definePreset:<P extends object=Record<string,number|string>,M=ScratchModel>(spec:PresetSpec<P,M>)=>Preset;
export type PresetMode='apply'|'replace'|'remove'|'reset';
export interface PresetOptions {mode?:PresetMode;instance?:string;params?:Record<string,number|string>;solver?:NonlinearSolver}
/** The command for one preset action. `replaces` lists the rule IDs an instance already had. */
export type PresetResult={ok:true;command:Command;instance:string;preset:string;params?:Record<string,number|string>;replaces?:string[]}|CommandFailure;
/** Make the add, replace or remove command that applies, replaces, resets or removes one instance of a preset. Run it with `reduce`.
 * @example const {command}=presetCommand(state,row,{params:{gap:24}});
 */
export const presetCommand:(state:State,preset:Preset,options?:PresetOptions)=>PresetResult;
/** The preset instances installed in a state, found by their rule names. */
export const listPresets:(state:State)=>Array<PresetInstance&{preset:string}>;
