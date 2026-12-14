// When a compatibility check is `unsupported` (constrain#16). Decided by comparing versions and nothing else: never by an error message, never by
// detecting whether an export exists. FEATURES names the first published release that has each capability (`null`: in no published release yet; none is `null` today).
// A published build older than that is `unsupported` for it. A development build (a checkout, a branch) is expected to have every listed capability,
// and so is any release at or past the version: a build that lacks what its version says it has is a `fail`, not an excuse.
// When a release ships a capability, set its `since` here.
export const FEATURES={
 'the window-algebra entry':{package:'@johnhenry/constrain',since:'0.2.0'},
 'the previous value passed to a listener':{package:'@johnhenry/constrain',since:'0.2.0'},
 'a declared peer range of Window Algebra':{package:'@johnhenry/constrain',since:'0.2.0'},
 'the extension-data slot':{package:'@johnhenry/window-algebra',since:'0.3.0'},
};
/** Why `feature` is not expected in a build (`{ build: 'development' | 'published', version }`), or `null` when it is expected. `semver` is the `semver` package. */
export const lacking=(feature,{build,version,semver})=>{
 const entry=FEATURES[feature];
 if(!entry)throw new RangeError(`Unknown compatibility feature ${JSON.stringify(feature)}`);
 if(build==='development')return null;
 if(entry.since!==null&&semver.gte(version,entry.since))return null;
 return `${entry.package} ${version} is a published release ${entry.since===null?`that predates ${feature} (no published release has it yet)`:`older than ${entry.since}, where ${feature} arrived`}`;
};
