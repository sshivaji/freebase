import { test, expect } from "@playwright/test";
const games = [
  '[Event "Sicilian"]\n[White "Alpha"]\n[Black "Beta"]\n[Date "2024.01.01"]\n1.e4 c5 2.Nf3 d6 3.d4 cxd4 4.Nxd4 Nf6 *',
  '[Event "Open"]\n[White "Gamma"]\n[Black "Delta"]\n[Date "2026.01.01"]\n1.e4 e5 2.Nf3 Nc6 3.d4 exd4 4.Nxd4 *',
  '[Event "Queen pawn"]\n[White "Alpha"]\n[Date "2025.01.01"]\n1.d4 d5 2.c4 e6 *',
  '[Event "Promotion"]\n[FEN "7k/P7/8/8/8/8/8/7K w - - 0 83"]\n83.a8=Q+ Kg7 84.Qa7+ *',
  '[Event "Side line only"]\n1.e4 (1.d4 d5 2.c4) e5 2.Nf3 *',
].join("\n\n");
for (const backend of ["row", "native", "legacy native"]) test(`Scoutfish filters, sorts, exports and invalidates edits (${backend} database)`, async ({ page }) => {
  await page.goto("./");
  const result = await page.evaluate(async ({games,backend}) => {
    const bulk = backend !== "row";
    const base = "/freebase/src/", { DatabaseClient } = await import(base + "database.ts");
    let db = new DatabaseClient();
    const lib = await db.request("create", {name:"Scout tests"});
    try {
      await db.request("import", {db:lib.id,text:games,bulk});
      if (backend === "legacy native") {
        const old:IDBDatabase=await new Promise((resolve)=>{const r=indexedDB.open("chesswizard-freebase");r.onsuccess=()=>resolve(r.result);});
        await new Promise<void>((resolve,reject)=>{const tx=old.transaction("nativeBlocks","readwrite"),r=tx.objectStore("nativeBlocks").openCursor();r.onsuccess=()=>{const c=r.result;if(c){const value=c.value;delete value.scout;c.update(value);c.continue();}};tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);});old.close();
      }
      const search = { scout: JSON.stringify({pattern:["Nd4"]}) };
      const progress: string[]=[];
      const query = (s:any=search) => db.request("query",{db:lib.id,search:s,limit:50,offset:0,sort:{column:"date",direction:"desc"}},(p:any)=>progress.push(p.message));
      const first = await query();
      const filtered = await query({...search,white:"Alpha"});
      const promotion = await query({scout:'{"white-move":"a8=Q"}'});
      const branch = await query({scout:'{"pattern":["Pc4","Pe4"]}'});
      const ids = await db.request("ids",{db:lib.id,search});
      const exported = await db.request("export",{db:lib.id,search});
      const game = await db.request("get",{id:first.rows[0].id});
      const plies=await db.request("scoutMatch",{pgn:game.pgn,query:search.scout});
      await db.request("save",{db:lib.id,id:game.id,revision:game.revision,pgn:'[Event "Replaced"]\n1.c4 e5 *'});
      const edited=await query();
      db.close(); db=new DatabaseClient();
      const reopened=await query();
      let invalid=""; try { await query({scout:'{"patern":["Nd4"]}'}); } catch(e) { invalid=String(e); }
      const database:IDBDatabase=await new Promise((resolve,reject)=>{const r=indexedDB.open("chesswizard-freebase");r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
      const cached=()=>new Promise<number>((resolve)=>{const r=database.transaction("scoutIndexes").objectStore("scoutIndexes").index("db").count(lib.id);r.onsuccess=()=>resolve(r.result);});
      const prebuilt=()=>new Promise<number>((resolve)=>{const r=database.transaction("nativeBlocks").objectStore("nativeBlocks").getAll();r.onsuccess=()=>resolve(r.result.filter((b:any)=>!!b.scout).length);});
      const cache=await cached()+await prebuilt();
      await db.request("deleteDatabase",{db:lib.id}); const afterDelete=await cached()+await prebuilt();database.close();
      return {names:first.rows.map((r:any)=>r.headers.Event), filtered:filtered.count,promotion:promotion.count,branch:branch.count, ids:ids.length,exported:await exported.text(),plies,edited:edited.count,reopened:reopened.count,invalid,progress,cache,afterDelete};
    } finally {db.close();}
  },{games,backend});
  expect(result.names).toEqual(["Open","Sicilian"]); expect(result.filtered).toBe(1);
  expect(result.promotion).toBe(1); expect(result.branch).toBe(0); expect(result.ids).toBe(2);
  expect(result.exported).toContain('Event "Sicilian"'); expect(result.exported).not.toContain('Event "Queen pawn"');
  expect(result.plies).toEqual([7]); expect(result.edited).toBe(1);expect(result.reopened).toBe(1);
  expect(result.invalid).toContain("Unknown Scoutfish rule");expect(result.progress.length).toBeGreaterThan(0);
  expect(result.cache).toBeGreaterThan(0);expect(result.afterDelete).toBe(0);
});

test("pattern builder opens the matching board and supports saved sequences",async({page})=>{
  await page.goto("./");
  await expect(page.getByRole("button",{name:"＋ Open database",exact:true})).toBeEnabled();
  await page.locator('input[type=file]').first().setInputFiles({name:"patterns.pgn",mimeType:"text/plain",buffer:Buffer.from(games)});
  await expect(page.getByRole("status")).toContainText("5 games imported");
  await page.getByRole("button",{name:"Find pattern…",exact:true}).click();
  await page.getByLabel("Required pieces",{exact:true}).fill("Nd4");
  await page.getByRole("button",{name:"Search patterns",exact:true}).click();
  await expect(page.locator(".fb-games-head")).toContainText("2 of 5");
  await page.locator(".fb-game-table tbody tr").first().click();
  await expect(page.locator(".fb-notation .current")).toHaveAttribute("aria-label", "4. Nxd4");
  await page.getByRole("button",{name:"Edit pattern",exact:true}).click();
  await page.getByLabel("Scoutfish query",{exact:true}).fill('{"patern":["Nd4"]}');
  await page.getByRole("button",{name:"Search patterns",exact:true}).click();
  await expect(page.getByRole("alert")).toContainText("Unknown Scoutfish rule");
  await page.getByLabel("Scoutfish query",{exact:true}).fill('{"streak":[{"white-move":"e4"},{"black-move":"c5"},{"white-move":"Nf3"}]}');
  await page.getByRole("button",{name:"Search patterns",exact:true}).click();
  await expect(page.locator(".fb-games-head")).toContainText("1 of 5");
  await page.getByRole("button",{name:"Filters",exact:true}).click();
  await page.locator(".fb-saved-searches summary").click();
  await page.getByLabel("Search name",{exact:true}).fill("Sicilian sequence");
  await page.getByRole("button",{name:"Save current search",exact:true}).click();
  await page.reload();
  await page.getByRole("button",{name:"Filters",exact:true}).click();
  await page.locator(".fb-saved-searches summary").click();
  await page.getByLabel("Saved search",{exact:true}).selectOption("Sicilian sequence");
  await page.getByRole("button",{name:"Load search",exact:true}).click();
  await expect(page.locator(".fb-games-head")).toContainText("1 of 5");
  await page.locator(".fb-game-table tbody tr").first().click();
  await expect(page.locator(".fb-notation .current")).toHaveAttribute("aria-label", "2. Nf3");
  await page.getByRole("button",{name:"Remove pattern",exact:true}).click();
  await expect(page.locator(".fb-games-head")).toContainText("5 of 5");
});

for (const bulk of [false, true]) test(`Scout cancellation leaves the database usable (${bulk ? 'native' : 'row'})`, async ({ page }) => {
  await page.goto("./");
  const result = await page.evaluate(async (bulk) => {
    const base = '/freebase/src/';
    const {DatabaseClient}=await import(base + 'database.ts'), {START}=await import(base + 'model.ts');
    const client=new DatabaseClient();
    try {
      const lib=await client.request('create',{name:'Cancel Scout'});
      const text=Array.from({length:bulk ? 16000 : 300},(_,i)=>`[Event "Cancel ${i}"]\n1.e4 c5 2.Nf3 d6 3.d4 cxd4 4.Nxd4 *`).join('\n\n');
      await client.request('import',{db:lib.id,text,bulk});
      const search=client.request('query',{db:lib.id,search:{scout:'{"pattern":["Qa8"]}',position:START},offset:0,limit:50},()=>search.cancel());
      let error=''; try { await search; } catch(e) {error=String(e);}
      const after=await client.request('query',{db:lib.id,search:{},offset:0,limit:5});
      return {error,count:after.count};
    } finally {client.close();}
  },bulk);
  expect(result.error).toContain('cancelled');expect(result.count).toBe(bulk ? 16000 : 300);
});
