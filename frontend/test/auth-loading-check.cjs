// Verify the actual authentication render branches and loading component.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const React = require('module').createRequire(require.resolve('react-test-renderer'))('react');
const {create, act} = require('react-test-renderer');
const esbuild = require('esbuild');
const app = fs.readFileSync(path.join(__dirname,'../src/App.jsx'),'utf8');
const screenStart = app.indexOf('function AuthLoadingScreen()');
const screenEnd = app.indexOf('function AuthField(', screenStart);
const branchStart = app.indexOf('  if (authState === "loading") {', app.indexOf('export default function App()'));
const branchEnd = app.indexOf('  if (duplicateTabBlocked', branchStart);
assert.ok(screenStart >= 0 && screenEnd > screenStart && branchStart >= 0 && branchEnd > branchStart);
const source = app.slice(screenStart, screenEnd) +
  '\nfunction Route({authState, invitationToken, currentUser, dataLoading}) {' +
  app.slice(branchStart, branchEnd) +
  'return dataLoading ? <LoadingScreen /> : <div id="dashboard" />; }';
const code = esbuild.transformSync(source,{loader:'jsx',jsx:'transform'}).code;
const stub = id => () => React.createElement('div',{id});
const scope = vm.createContext({
  React, AuthCard: ({children}) => React.createElement('section',null,children), Clock: stub('clock'),
  LoginScreen: stub('login'), ClaimScreen: stub('claim'), InvitationAcceptScreen: stub('invite'),
  LoadingScreen: stub('dashboard-skeleton'), acceptInvitation: ()=>{}, unclaimedMembers: [],
  handleClaim: ()=>{}, handleLogin: ()=>{}, now:0
});
vm.runInContext(code+'\nthis.Route=Route;',scope);
let root;
const render=props=>act(()=>{
  const element=React.createElement(scope.Route,props);
  if(root) root.update(element); else root=create(element);
});
const has=id=>root.root.findAllByProps({id}).length>0;
render({authState:'loading',currentUser:null,dataLoading:true});
assert.equal(root.root.findByProps({role:'status'}).props['aria-busy'],'true');
assert.ok(!has('dashboard-skeleton') && !has('dashboard'));
render({authState:'login',currentUser:null,dataLoading:true});
assert.ok(has('login') && !has('dashboard-skeleton'));
render({authState:'claim',currentUser:null,dataLoading:true});
assert.ok(has('claim') && !has('dashboard-skeleton'));
render({authState:'invite',invitationToken:'example',currentUser:null,dataLoading:true});
assert.ok(has('invite') && !has('dashboard-skeleton'));
render({authState:'ready',currentUser:null,dataLoading:true});
assert.ok(!has('dashboard-skeleton') && !has('dashboard'));
render({authState:'ready',currentUser:{id:'member'},dataLoading:true});
assert.ok(has('dashboard-skeleton'));
render({authState:'ready',currentUser:{id:'member'},dataLoading:false});
assert.ok(has('dashboard'));
render({authState:'login',currentUser:null,dataLoading:true});
assert.ok(has('login') && !has('dashboard-skeleton'));
act(()=>root.unmount());
console.log('PASS: authentication loading, login/claim/invite, authenticated dashboard loading and logout');
