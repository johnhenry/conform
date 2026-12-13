// Preserve bookmarks to demos that used to live alongside the reference.
const moved=new Set(['relationships','recipes','arguments','allocation','affine','timeline','colors','products']);
const redirectExample=()=>{
 const method=document.getElementById(location.hash.slice(1));
 if(method?.matches('[data-api-method], #types details')){
  method.open=true;
  method.scrollIntoView();
 }
 if(moved.has(location.hash.slice(1)))location.replace('./'+location.hash);
};
window.addEventListener('hashchange',redirectExample);
redirectExample();
