// Uses only the PostgreSQL runtime already bundled locally; never targets an existing database.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, openSync, closeSync, realpathSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const pgBin=process.env.PG_BIN_DIR || path.join(root,"dist","FamilyTree-Offline-v1.2.1-corrected","runtime","postgres","bin");
const exe=(name)=>path.join(pgBin,name+(process.platform==="win32"?".exe":""));
if(!existsSync(exe("initdb"))) throw new Error("Set PG_BIN_DIR to the existing PostgreSQL runtime.");
mkdirSync(path.join(root,"dist"),{recursive:true});
const scratch=mkdtempSync(path.join(root,"dist","database-backup-test-"));
const data=path.join(scratch,"postgres");
const env={...process.env,DATABASE_URL:"postgresql://family_test@127.0.0.1:55439/family_backup_test?schema=public",STORAGE_DIR:path.join(scratch,"storage"),RUN_DATABASE_BACKUP_TESTS:"1"};
function run(file,args){const result=spawnSync(file,args,{cwd:root,env,stdio:"inherit",windowsHide:true});if(result.error||result.status!==0)throw new Error(`Verification command failed: ${path.basename(file)} (${result.status})`);}
let server, web, passed=false, stopped=false;
const fd=openSync(path.join(scratch,"postgres.log"),"a");
try{
  const occupied=spawnSync(exe("pg_isready"),["-h","127.0.0.1","-p","55439"],{stdio:"ignore",windowsHide:true});
  if(occupied.status===0) throw new Error("Test port 55439 is already in use; not touching that server.");
  run(exe("initdb"),["-D",data,"-U","family_test","-A","trust","-E","UTF8"]);
  server=spawn(exe("postgres"),["-D",data,"-h","127.0.0.1","-p","55439"],{stdio:["ignore",fd,fd],windowsHide:true});
  let ready=false;
  for(let i=0;i<40;i++){if(spawnSync(exe("pg_isready"),["-h","127.0.0.1","-p","55439"],{stdio:"ignore",windowsHide:true}).status===0){ready=true;break;}await new Promise(r=>setTimeout(r,250));}
  if(!ready)throw new Error(`Test database did not start. Logs: ${scratch}`);
  run(exe("createdb"),["-h","127.0.0.1","-p","55439","-U","family_test","family_backup_test"]);
  run(process.execPath,[path.join(root,"node_modules","prisma","build","index.js"),"migrate","deploy"]);
  run(process.execPath,[path.join(root,"node_modules","vitest","vitest.mjs"),"run","tests/integration/database-backup.test.ts"]);
  if(process.argv.includes("--ui")){
    // This disposable fixture is intentionally separate from every real installation.
    const {PrismaClient}=await import("@prisma/client");
    const {hash}=await import("@node-rs/argon2");
    const fixture=new PrismaClient({datasourceUrl:env.DATABASE_URL});
    try{
      await fixture.user.update({where:{username:"admin"},data:{passwordHash:await hash("BackupFixture-Only2026!"),mustChangePassword:false}});
    }finally{await fixture.$disconnect();}
    rmSync(path.join(scratch,"storage","backups"),{force:true});
    mkdirSync(path.join(scratch,"storage","backups"));
    web=spawn(process.execPath,[path.join(root,"node_modules","next","dist","bin","next"),"start","--hostname","127.0.0.1","--port","8092"],{cwd:root,env:{...env,SESSION_COOKIE_SECURE:"false"},stdio:"inherit",windowsHide:true});
    console.log(`UI_FIXTURE_STORAGE=${scratch}`);
    console.log("UI_FIXTURE_URL=http://127.0.0.1:8092; press Enter to stop and remove the disposable fixture.");
    await new Promise(resolve=>process.stdin.once("data",resolve));
  }
  passed=true;
}finally{
  if(web){if(process.platform==="win32")spawnSync("taskkill",["/PID",String(web.pid),"/T","/F"],{stdio:"ignore",windowsHide:true});else web.kill();}
  if(server){const stop=spawnSync(exe("pg_ctl"),["-D",data,"stop","-m","fast","-w"],{stdio:"inherit",windowsHide:true});stopped=stop.status===0;}
  closeSync(fd);
  if(passed&&stopped&&realpathSync(scratch).startsWith(path.join(realpathSync(root),"dist","database-backup-test-"))){rmSync(scratch,{recursive:true});}
}
console.log("DATABASE_BACKUP_ROUNDTRIP_AND_ROLLBACK=PASS");
