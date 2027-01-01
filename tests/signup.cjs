// Run the production handler with fake HTTP and Auth services. No live users.
const {stripTypeScriptTypes} = require("node:module");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const source = stripTypeScriptTypes(readFileSync("supabase/functions/teacher-activate/index.ts", "utf8"));
let handler;
const calls = [];
const deno = {
  serve: fn => handler = fn,
  env: {get: k => k === "SUPABASE_URL" ? "https://stub.supabase.co" : "SERVER_ONLY"},
};
const fakeFetch = async (url,opts) => {
  const body = JSON.parse(opts.body);
  assert.equal(opts.headers.Authorization,"Bearer SERVER_ONLY");
  calls.push(url);
  if (url.endsWith("/mb_signup_available")) {
    assert.deepEqual(Object.keys(body), ["addr"]);
    return Response.json(body.addr === "sample.teacher@gmail.com");
  }
  assert.equal(url,"https://stub.supabase.co/auth/v1/admin/users");
  assert.equal(opts.method,"POST");
  const hash = require("node:crypto").createHash("sha256").update("sample.teacher@gmail.com").digest("hex");
  assert.deepEqual(body,{
    email:"t-"+hash.slice(0,48)+"@teacher.stub.supabase.co",
    password:"Test-only-2027",email_confirm:true,app_metadata:{mb_gmail:"sample.teacher@gmail.com"},
  });
  return Response.json({id:"newid"});
};
new Function("Deno","fetch",source)(deno,fakeFetch);
async function test(extra,status,count) {
  calls.length=0;
  const input={email:"sample.teacher@gmail.com",password:"Test-only-2027",...extra};
  const res=await handler(new Request("https://stub.supabase.co/functions/v1/teacher-activate",{
    method:"POST",body:JSON.stringify(input)
  }));
  assert.equal(res.status,status);
  assert.equal(calls.length,count);
  const body=await res.text();
  assert.doesNotMatch(body,/SERVER_ONLY|Test-only|sample.teacher/);
  if (status===200) assert.deepEqual(JSON.parse(body),{ok:true});
}
(async()=>{
  await test({email:"user@example.org"},400,0);
  await test({password:"short"},400,0);
  await test({invitation:"old"},400,0);
  await test({email:"reserved@gmail.com"},400,1);
  await test({role:"admin",is_owner:true,app_metadata:{admin:true}},200,2);
  console.log("OK: self-registration, admin separation, duplicate and password checks");
})();
