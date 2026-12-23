import {readdirSync} from 'node:fs';
for(const root of ['frontend/public','frontend/dist','dist']){
  const files=readdirSync(root,{recursive:true});
  const unsafe=files.filter(file=>/\.(xlsx?|sql|csv|pem|key|p12|pfx|sqlite3?|dump|bak|py|zip|tar|gz|tgz|7z|rar|ts|tsx|jsx)$/i.test(file)||/(^|\/)\.env[^/]*$/.test(file)||/(^|\/)(node_modules|\.git|\.aistudio|\.checkpoints)(\/|$)/.test(file));
  if(unsafe.length)throw Error('Review internal files in '+root+': '+unsafe.join(', '));
}
console.log('Public asset checks passed');
