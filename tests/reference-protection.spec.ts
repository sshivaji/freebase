import { test, expect, type Page } from '@playwright/test';

const original = '[White "Reference White"]\n[Black "Reference Black"]\n1.e4 {Keep this note} e5 2.Nf3 Nc6 *';
async function seed(page: Page) {
  await page.goto('./');
  await expect(page.locator('.fb-db.active')).toContainText('My games');
  const id = await page.evaluate(async (pgn) => {
    const modulePath = '/freebase/src/database.ts';
    const { DatabaseClient } = await import(modulePath);
    const client = new DatabaseClient();
    try {
      const library = await client.request('create', { name: 'Protected reference', readOnly: true });
      await client.request('import', { db: library.id, text: pgn, bulk: true });
      localStorage.setItem('freebase.active', library.id);
      return library.id;
    } finally { client.close(); }
  }, original);
  await page.reload();
  await expect(page.locator('.fb-db.active')).toContainText('Protected reference');
  return id;
}
async function snapshot(page: Page) {
  return page.evaluate(async () => {
    const modulePath = '/freebase/src/database.ts';
    const { DatabaseClient } = await import(modulePath);
    const client = new DatabaseClient();
    try {
      const result = [];
      for (const library of await client.request('libraries')) {
        const pgn = await (await client.request('export', {db: library.id})).text();
        result.push({name: library.name, count: library.count, pgn});
      }
      return result;
    } finally { client.close(); }
  });
}

for (const bulk of [false, true]) test(`${bulk ? 'native' : 'row'} reference databases reject implicit writes and allow explicit revision-checked replacement`, async ({ page }) => {
  await page.goto('./');
  const result = await page.evaluate(async ({bulk, pgn}) => {
    const modulePath = '/freebase/src/database.ts';
    const { DatabaseClient } = await import(modulePath);
    const client = new DatabaseClient();
    try {
      const library = await client.request('create', {name:'Reference', readOnly:true});
      await client.request('import', {db:library.id, text:pgn, bulk});
      const query = () => client.request('query', {db:library.id, search:{}, offset:0, limit:50});
      const first = await client.request('get', {id:(await query()).rows[0].id});
      const errors: string[] = [];
      const attempt = async (op: string, args: any) => {
        try { await client.request(op, {db:library.id, ...args}); errors.push('UNEXPECTED SUCCESS'); }
        catch (error) { errors.push(String(error)); }
      };
      await attempt('import', {text:'1.d4 d5 *'});
      await attempt('save', {pgn:'1.d4 d5 *'});
      await attempt('save', {pgn:'1.d4 d5 *', replaceReference:true}); // cannot append via replace
      await attempt('save', {id:first.id, revision:first.revision, pgn:'1.d4 d5 *'});
      await attempt('deleteGames', {ids:[first.id]});
      await attempt('editHeaders', {change:{field:'White', value:'Changed'}});
      const unchanged = await client.request('get', {id:first.id});
      const replaced = await client.request('save', {db:library.id, id:first.id, revision:first.revision, pgn:pgn.replace('Keep this note', 'Replacement note'), replaceReference:true});
      let conflict = '';
      try { await client.request('save', {db:library.id, id:first.id, revision:first.revision, pgn, replaceReference:true}); }
      catch (error) { conflict=String(error); }
      return {errors, unchanged:unchanged.pgn === first.pgn, replaced, count:(await query()).count, conflict};
    } finally { client.close(); }
  }, {bulk, pgn:original});
  expect(result.errors).toHaveLength(6);
  for (const error of result.errors) expect(error).toContain('reference database');
  expect(result.unchanged).toBe(true);
  expect(result.replaced.pgn).toContain('Replacement note');
  expect(result.count).toBe(1);
  expect(result.conflict).toContain('changed in another tab');
});

test('existing large collections are protected without rewriting their indexes', async ({ page }) => {
  await page.goto('./');
  const result = await page.evaluate(async () => {
    const modulePath = '/freebase/src/database.ts';
    const { DatabaseClient } = await import(modulePath);
    const client = new DatabaseClient();
    try {
      const lib = await client.request('create', {name:'Legacy large database'});
      await client.request('import', {db:lib.id, bulk:true, text:Array.from({length:10000}, (_,i)=>`[Event "Game ${i}"]\n1.e4 e5 *`).join('\n\n')});
      let error = '';
      try { await client.request('save', {db:lib.id, pgn:'1.d4 *'}); } catch(e) {error=String(e);}
      return {error, count:(await client.request('query', {db:lib.id, search:{event:'Game 9999',eventExact:true},offset:0,limit:10})).count};
    } finally {client.close();}
  });
  expect(result.error).toContain('reference database');
  expect(result.count).toBe(1);
});

test('samples always open a separate database and preserve the reference and open editor', async ({ page }) => {
  await seed(page);
  await page.getByRole('row', {name:'Open Reference White – Reference Black', exact:true}).click();
  await page.getByRole('button', {name:'Next move', exact:true}).click();
  const before = (await snapshot(page)).find(l=>l.name==='Protected reference');
  await page.getByRole('button', {name:'Try sample games', exact:true}).click();
  await expect(page.getByRole('status')).toContainText('3 games imported');
  await expect(page.locator('.fb-db.active')).toContainText('Sample games');
  await expect(page.locator('.fb-games-head')).toContainText('3 of 3');
  const after = await snapshot(page);
  expect(after.find(l=>l.name==='Protected reference')).toEqual(before);
  expect(after.find(l=>l.name==='Sample games')?.count).toBe(3);
  await page.locator('.fb-db').filter({hasText:'Protected reference'}).click();
  await expect(page.locator('.fb-navigation')).toContainText('1. e4');
});

test('save makes a separate copy; reference replacement is explicit; paste goes to My games', async ({ page }) => {
  await seed(page);
  await page.getByRole('row', {name:'Open Reference White – Reference Black', exact:true}).click();
  await page.getByRole('button', {name:'Next move', exact:true}).click();
  const before = (await snapshot(page)).find(l=>l.name==='Protected reference');
  await page.getByRole('button', {name:'Edit comment', exact:true}).click();
  await page.getByLabel('Comment', {exact:true}).fill('My own analysis');
  await page.getByRole('button', {name:'Apply', exact:true}).click();
  await expect(page.getByRole('combobox', {name:'Save to database',exact:true})).toContainText('My games');
  await page.getByRole('button', {name:/^Save game/}).click();
  await expect(page.getByRole('status')).toContainText('Saved a copy in “My games”');
  let data = await snapshot(page);
  expect(data.find(l=>l.name==='Protected reference')).toEqual(before);
  expect(data.find(l=>l.name==='My games')?.pgn).toContain('My own analysis');
  await page.getByText('More ▾', {exact:true}).click();
  await page.getByRole('button', {name:'Replace game in reference database',exact:true}).click();
  await expect(page.getByRole('status')).toContainText('Reference game replaced');
  data = await snapshot(page);
  expect(data.find(l=>l.name==='Protected reference')?.count).toBe(1);
  expect(data.find(l=>l.name==='Protected reference')?.pgn).toContain('My own analysis');
  await page.getByText('Database actions ▾', {exact:true}).click();
  await expect(page.getByRole('button', {name:'Edit game headers…',exact:true})).toBeDisabled();
  await page.getByRole('checkbox', {name:'Select Reference White – Reference Black',exact:true}).check();
  await expect(page.getByRole('button', {name:'Move selected games to Trash…',exact:true})).toBeDisabled();
  await page.getByRole('button', {name:'Paste PGN',exact:true}).click();
  await page.getByLabel('PGN text').fill('[White "Pasted game"]\n1.d4 d5 *');
  await page.getByRole('button', {name:'Import into My games',exact:true}).click();
  await expect(page.getByRole('status')).toContainText('1 games imported into “My games”');
  await expect(page.locator('.fb-db.active')).toContainText('My games');
  expect((await snapshot(page)).find(l=>l.name==='Protected reference')).toEqual(data.find(l=>l.name==='Protected reference'));
});

test('whole-game analysis checkpoints save one copy outside the reference', async ({ page }) => {
  await seed(page);
  await page.getByRole('row', {name:'Open Reference White – Reference Black', exact:true}).click();
  const before = (await snapshot(page)).find(l=>l.name==='Protected reference');
  await page.getByRole('button', {name:'Analyze whole game…',exact:true}).click();
  const dialog = page.getByRole('dialog', {name:'analyze',exact:true});
  await dialog.getByLabel('Depth per position', {exact:true}).fill('4');
  await dialog.getByRole('button', {name:'Analyze and save',exact:true}).click();
  await expect(page.getByRole('status')).toContainText('Analysis saved in “My games”', {timeout:30000});
  const after = await snapshot(page);
  expect(after.find(l=>l.name==='Protected reference')).toEqual(before);
  expect(after.find(l=>l.name==='My games')?.count).toBe(1);
  expect(after.find(l=>l.name==='My games')?.pgn).toContain('[%eval');
  expect(after.find(l=>l.name==='My games')?.pgn).toContain('Keep this note');
});

test('practice saves outside the reference database', async ({ page }) => {
  await seed(page);
  await page.getByRole('row', {name:'Open Reference White – Reference Black', exact:true}).click();
  const before = (await snapshot(page)).find(l=>l.name==='Protected reference');
  await page.getByRole('button', {name:'Practice options…',exact:true}).click();
  const dialog = page.getByRole('dialog', {name:'play',exact:true});
  await dialog.getByLabel('Use clocks', {exact:true}).uncheck();
  await dialog.getByRole('button', {name:'Start practice',exact:true}).click();
  await expect(dialog.getByLabel('Your move', {exact:true})).toBeEnabled();
  await dialog.getByLabel('Your move', {exact:true}).fill('d4');
  await dialog.getByRole('button', {name:'Play move',exact:true}).click();
  await expect(dialog.getByLabel('Your move', {exact:true})).toBeEnabled();
  await dialog.getByRole('button', {name:'Pause game',exact:true}).click();
  await dialog.getByRole('button', {name:'Save practice copy',exact:true}).click();
  await expect(dialog).toContainText('Saved a separate game');
  const after = await snapshot(page);
  expect(after.find(l=>l.name==='Protected reference')).toEqual(before);
  expect(after.find(l=>l.name==='My games')?.count).toBe(1);
});
