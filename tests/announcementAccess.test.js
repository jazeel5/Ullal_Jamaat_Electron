const {test}=require('node:test');
const assert=require('node:assert/strict');
test('delete visibility follows server account permissions',async()=>{
 const {canDeleteAnnouncement}=await import('../react_ejamaat/src/lib/announcementAccess.js');
 for(const account of [null,{role:'member'},{role:'member',designation:'Treasurer'},{role:'FAMILY',designation:'Admin'},{role:'super_admin',is_active:false}])assert.equal(canDeleteAnnouncement(account),false);
 for(const account of [{role:'super_admin'},{role:'member',designation:'Admin'},{role:'member',designation:'President'},{role:'member',designation:'Secretary'}])assert.equal(canDeleteAnnouncement(account),true);
});
