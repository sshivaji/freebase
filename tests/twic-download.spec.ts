import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { TextReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js';

const pgn='[Event "TWIC fixture"]\n[White "Latest White"]\n[Black "Latest Black"]\n[Date "2026.10.12"]\n[Result "1-0"]\n1.e4 e5 2.Nf3 Nc6 1-0\n\n[Event "Another tournament"]\n[White "Second White"]\n[Black "Second Black"]\n[Result "*"]\n1.d4 d5 2.c4 *\n';
function manifest(issue=1666,text=pgn) {
  return {format:1,issue,published:'2026-10-12',games:2,file:`twic${issue}.pgn`,bytes:Buffer.byteLength(text),sha256:createHash('sha256').update(text).digest('hex'),source:'https://theweekinchess.com/twic',checkedAt:Date.now()};
}
async function routes(context:BrowserContext, options:{issue?:()=>number;text?:()=>string;status?:()=>number}={}) {
  let downloads=0;
  await context.route('**/data/twic/latest.json',route=>route.fulfill({status:options.status?.()||200,contentType:'application/json',body:JSON.stringify(manifest(options.issue?.(),options.text?.()))}));
  await context.route('**/data/twic/twic*.pgn',route=>{downloads++;return route.fulfill({contentType:'application/x-chess-pgn',body:options.text?.()||pgn});});
  return ()=>downloads;
}
async function libraries(page:Page) {
  return page.evaluate(async()=>{
    const path='/freebase/src/database.ts';const {DatabaseClient}=await import(path);const client=new DatabaseClient();
    try {return await client.request('libraries');} finally {client.close();}
  });
}
const downloadsPage = (page: Page) => page.locator('#fb-sidebar').getByRole('button', {name:'Get databases',exact:true});
const savedDatabase = (page: Page, name: string) => page.locator(`#fb-sidebar .fb-saved-db[title="${name}"]`);
async function startWithTwic(page: Page) {
  await page.goto('./');
  await expect(page.getByRole('heading',{name:'TWIC 1666',exact:true})).toBeVisible();
}
test('startup downloads a separate reference, opens it, supports replay/search and reuses it on reload',async({page,context})=>{
  const downloads=await routes(context);
  await startWithTwic(page);
  await expect(savedDatabase(page, 'TWIC 1666')).toHaveAttribute('aria-current','page');
  await expect(page.locator('.fb-games-head')).toContainText('2 of 2');
  await page.getByRole('row',{name:'Open Latest White – Latest Black',exact:true}).click();
  await page.getByRole('button',{name:'Next move',exact:true}).click();
  await expect(page.locator('.fb-navigation')).toContainText('1. e4');
  await savedDatabase(page, 'TWIC 1666').click();
  await page.getByPlaceholder('Search players or events…').fill('Second White');
  await expect(page.locator('.fb-games-head')).toContainText('1 of 2');
  expect((await libraries(page)).find((l:any)=>l.id==='twic-1666')).toMatchObject({count:2,readOnly:true,storage:'native-v1',twic:{complete:true}});
  await page.reload();
  await downloadsPage(page).click();
  await expect(page.locator('.fb-twic')).toContainText('2 games');
  expect(downloads()).toBe(1);
  expect((await libraries(page)).filter((l:any)=>l.twic)).toHaveLength(1);
});
test('new issues keep existing databases and the open workspace',async({page,context})=>{
  let issue=1666;await routes(context,{issue:()=>issue});
  await startWithTwic(page);
  await page.getByRole('row',{name:'Open Latest White – Latest Black',exact:true}).click();
  await page.getByRole('button',{name:'Next move',exact:true}).click();
  await page.getByRole('button',{name:'Add comment',exact:true}).click();
  await page.getByLabel('Comment',{exact:true}).fill('Keep my unsaved analysis');
  await page.getByRole('button',{name:'Apply',exact:true}).click();
  issue=1667;
  await downloadsPage(page).click();
  await page.getByRole('button',{name:'Check for newer issue',exact:true}).click();
  await expect(page.locator('.fb-twic')).toContainText('TWIC 1667');
  await expect(page.getByRole('button',{name:'Check for newer issue',exact:true})).toBeVisible();
  await expect(savedDatabase(page, 'TWIC 1666')).toBeVisible();
  await page.getByRole('navigation',{name:'Workspace views'}).getByRole('button',{name:'Board',exact:true}).click();
  await expect(page.locator('.fb-navigation')).toContainText('1. e4');
  await expect(page.getByText('Keep my unsaved analysis',{exact:true})).toBeVisible();
  expect((await libraries(page)).filter((l:any)=>l.twic).map((l:any)=>l.count)).toEqual([2,2]);
});
test('network errors can be retried; deleting an issue disables automatic reimport',async({page,context})=>{
  let status=503;const downloads=await routes(context,{status:()=>status});
  await page.goto('./');
  await downloadsPage(page).click();
  await expect(page.locator('.fb-twic')).toContainText('unavailable right now');
  expect((await libraries(page)).filter((l:any)=>l.twic)).toHaveLength(0);
  status=200;await page.getByRole('button',{name:'Retry TWIC',exact:true}).click();
  await expect(page.locator('.fb-twic')).toContainText('2 games');
  await page.locator('#fb-sidebar').getByRole('button',{name:'All databases',exact:true}).click();
  await page.getByLabel('Actions for TWIC 1666',{exact:true}).click();
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'Delete database',exact:true}).click();
  await expect(savedDatabase(page, 'TWIC 1666')).toHaveCount(0);
  await downloadsPage(page).click();
  await expect(page.getByRole('checkbox',{name:'Keep TWIC up to date automatically'})).not.toBeChecked();
  await page.reload();
  await expect(savedDatabase(page, 'My games')).toBeVisible();
  await expect(savedDatabase(page, 'TWIC 1666')).toHaveCount(0);
  expect(downloads()).toBe(1);
});
test('checksum mismatch never creates or modifies a database',async({page,context})=>{
  await routes(context);
  await context.route('**/data/twic/twic*.pgn',route=>route.fulfill({body:pgn.replace('Latest White','Wrong! White')}));
  await page.goto('./');
  await downloadsPage(page).click();
  await expect(page.locator('.fb-twic')).toContainText('checksum failed');
  expect((await libraries(page)).filter((l:any)=>l.twic)).toHaveLength(0);
});
test('two tabs share the import lock and download each issue once',async({page,context})=>{
  const downloads=await routes(context), second=await context.newPage();
  await Promise.all([page.goto('./'),second.goto('./')]);
  await Promise.all([downloadsPage(page).click(), downloadsPage(second).click()]);
  // Includes cold WASM startup, indexing, and acquiring the other tab's lock.
  await expect(page.locator('.fb-twic')).toContainText('2 games', {timeout:15000});
  await expect(second.locator('.fb-twic')).toContainText('2 games', {timeout:15000});
  expect(downloads()).toBe(1);
  expect((await libraries(page)).filter((l:any)=>l.twic)).toHaveLength(1);
});
test('cancelled imports retain committed games and retry without duplicates',async({page})=>{
  await page.goto('./');await expect(savedDatabase(page, 'My games')).toBeVisible();
  const text=Array.from({length:30000},(_,i)=>`[Event "Issue game ${i}"]\n1.e4 {${'A comment '.repeat(40)}} e5 2.Nf3 Nc6 *\n`).join('\n');
  const result=await page.evaluate(async({text,manifest})=>{
    const path='/freebase/src/database.ts';const {DatabaseClient}=await import(path);const client=new DatabaseClient();
    try {
      const file=new File([text],manifest.file);
      const task=client.request('importTwic',{manifest,file},()=>task.cancel());
      const first=await task;
      const retry=await client.request('importTwic',{manifest,file});
      const again=await client.request('importTwic',{manifest,file});
      let guarded='';
      try {await client.request('import',{db:retry.library.id,text:'1.d4 *'});} catch(error) {guarded=String(error);}
      return {cancelled:first.cancelled,partial:first.library?.count,count:retry.library.count,complete:retry.library.twic.complete,reimported:again.imported,guarded};
    } finally {client.close();}
  },{text,manifest:manifest(1666,text)});
  expect(result.cancelled).toBe(true);expect(result.partial).toBeGreaterThan(0);
  expect(result.count).toBe(30000);expect(result.complete).toBe(true);expect(result.reimported).toBe(0);
  expect(result.guarded).toContain('reference database');
});

test('database downloads are reachable from the board alongside unpinned saved libraries', async ({page}) => {
  await page.goto('./');
  await expect(savedDatabase(page, 'My games')).toBeVisible();
  await downloadsPage(page).click();
  await expect(page.getByRole('heading',{name:'Get databases',exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:'TWIC archive',exact:true})).toHaveAttribute('href','https://theweekinchess.com/twic');
  await expect(page.getByRole('link',{name:'Lumbra’s PGN downloads',exact:true})).toHaveAttribute('href','https://lumbrasgigabase.com/en/download-area-en/');
  await expect(page.getByRole('button',{name:'Import files',exact:true})).toBeVisible();
  for (const site of ['Lichess', 'Chess.com']) {
    const panel = page.getByRole('region', {name: site, exact: true});
    await expect(panel.getByRole('button', {name: site === 'Lichess' ? 'Import Lichess studies' : 'Import collection PGN'})).toBeVisible();
    await panel.getByRole('button', {name: `Import games from ${site}`, exact: true}).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('textbox',{name:`${site} username`,exact:true})).toBeVisible();
    await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  }
});

test('Get databases can download and open the latest TWIC issue on demand', async ({page, context}) => {
  const downloads = await routes(context);
  await page.addInitScript(() => localStorage.setItem('freebase.twic.auto', 'false'));
  await page.goto('./');
  await downloadsPage(page).click();
  const twic = page.getByRole('region', {name:'The Week in Chess', exact:true});
  await expect(twic.getByRole('checkbox', {name:'Keep TWIC up to date automatically'})).not.toBeChecked();
  expect(downloads()).toBe(0);
  await twic.getByRole('button', {name:'Download latest issue', exact:true}).click();
  await twic.getByRole('button', {name:'Open TWIC 1666', exact:true}).click();
  await expect(page.getByRole('heading', {name:'TWIC 1666', exact:true})).toBeVisible();
  await expect(page.getByRole('row', {name:'Open Latest White – Latest Black', exact:true})).toBeVisible();
  expect(downloads()).toBe(1);
});

test('Get databases imports a downloaded PGN ZIP by drop and a PGN.GZ by file picker', async ({page}) => {
  const zip = new ZipWriter(new Uint8ArrayWriter(), {useWebWorkers: false});
  await zip.add('twic/archive.pgn', new TextReader(pgn));
  await zip.add('__MACOSX/._archive.pgn', new TextReader('Mac archive metadata'));
  const bytes = await zip.close();
  await page.goto('./');
  await downloadsPage(page).click();
  const drop = page.getByRole('button', {name:'Import files', exact:true});
  await expect(drop).toBeEnabled();
  const transfer = await page.evaluateHandle(content => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array(content)], 'TWIC archive.zip'));
    return data;
  }, [...bytes]);
  await drop.dispatchEvent('drop', {dataTransfer: transfer});
  await expect(page.getByRole('heading', {name:'TWIC archive', exact:true})).toBeVisible();
  await expect(page.getByRole('row', {name:'Open Latest White – Latest Black', exact:true})).toBeVisible();
  await expect(page.locator('.fb-games-head')).toContainText('2 of 2');

  await downloadsPage(page).click();
  const chooser = page.waitForEvent('filechooser');
  await drop.click();
  await (await chooser).setFiles({name:'Masters.pgn.gz', mimeType:'application/gzip', buffer:gzipSync(pgn)});
  await expect(page.getByRole('heading', {name:'Masters', exact:true})).toBeVisible();
  await expect(page.locator('.fb-games-head')).toContainText('2 of 2');
  await expect(savedDatabase(page, 'TWIC archive')).toBeVisible();
});

test('an unusable archive keeps the user on Get databases with no empty collection', async ({page}) => {
  await page.goto('./');
  await downloadsPage(page).click();
  await expect(page.getByRole('button', {name:'Import files', exact:true})).toBeEnabled();
  await page.locator('input[aria-label="Database files"]').setInputFiles({name:'Broken.zip', mimeType:'application/zip', buffer:Buffer.from('invalid ZIP')});
  await expect(page.getByRole('alert')).toContainText('Could not open “Broken.zip”');
  await expect(page.getByRole('heading', {name:'Get databases', exact:true})).toBeVisible();
  expect((await libraries(page)).map((library: {name: string}) => library.name)).toEqual(['My games']);
});

test('archive ranges skip saved issues, retry the same batch and catch up on reconnect', async ({page,context}) => {
  let latest = 1666, failIssue = 1664;
  const downloaded:number[] = [];
  await routes(context, {issue:() => latest});
  await context.route('**/data/twic/catalog.json', route => route.fulfill({ json: {
    checkedAt:Date.now(), issues:Array.from({length:latest-1649}, (_,i)=>manifest(latest-i)),
  }}));
  await context.route(/\/data\/twic\/twic\d+g\.zip$/, async route => {
    const issue = Number(/twic(\d+)g\.zip/.exec(route.request().url())![1]);
    downloaded.push(issue);
    if (issue === failIssue) return route.fulfill({status:503});
    const zip = new ZipWriter(new Uint8ArrayWriter(), {useWebWorkers:false});
    await zip.add(`twic${issue}.pgn`, new TextReader(pgn));
    return route.fulfill({contentType:'application/zip',body:Buffer.from(await zip.close())});
  });
  await startWithTwic(page);
  await downloadsPage(page).click();
  const twic = page.getByRole('region', {name:'TWIC games'});
  await twic.getByText('Download more issues', {exact:true}).click();
  await expect(twic).toContainText('1663–1666');
  await expect(twic).toContainText('1 already saved');
  await twic.getByRole('button', {name:'Download 3 issues',exact:true}).click();
  await expect(twic).toContainText('TWIC 1664 download failed');
  failIssue = 0;
  await twic.getByRole('button', {name:'Retry TWIC'}).click();
  await expect(twic).toContainText('2 downloaded · 2 already saved');
  expect(downloaded).toEqual([1663,1664,1664,1665]);
  await twic.getByLabel('Issues to download').selectOption('range');
  await twic.getByLabel('From issue').fill('1651');
  await twic.getByLabel('Through issue').fill('1650');
  await expect(twic.getByRole('button', {name:'Download issues',exact:true})).toBeDisabled();
  await twic.getByLabel('Through issue').fill('1651');
  await twic.getByRole('button', {name:'Download 1 issue',exact:true}).click();
  await expect(twic.getByRole('button', {name:'Open TWIC 1651'})).toBeVisible();
  await expect(twic).toContainText('1 downloaded · 0 already saved');
  latest=1669;
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await expect(twic.getByRole('button', {name:'Open TWIC 1669'})).toBeVisible();
  await expect(twic).toContainText('3 downloaded · 0 already saved');
  expect(downloaded).toEqual([1663,1664,1664,1665,1651,1667,1668]);
  expect((await libraries(page)).filter((lib:any)=>lib.twic?.complete)).toHaveLength(8);
});
