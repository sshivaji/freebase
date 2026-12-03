import { test, expect } from '@playwright/test';
for (const bulk of [false, true]) test(`events and crosstables use filtered games and replay their results (${bulk ? 'native' : 'row'})`, async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('.fb-db.active')).toBeVisible();
  await page.evaluate(async (bulk) => {
    const base = '/freebase/src/'; const { DatabaseClient } = await import(base + 'database.ts');
    const client = new DatabaseClient();
    try {
      const library = await client.request('create', { name: 'Club events' });
      const games = [
        ['Final', 'A', 'B', '1-0', '1'], ['Final', 'B', 'A', '1/2-1/2', '2'], ['Final', 'A', 'B', '*', '3'], ['Final junior', 'A', 'C', '0-1', '1'],
      ].map(([event, white, black, result, round]) => `[Event "${event}"]\n[White "${white}"]\n[Black "${black}"]\n[Round "${round}"]\n[Date "2025.01.01"]\n1.e4 e5 ${result}`).join('\n\n');
      await client.request('import', { db: library.id, bulk, text: games }); localStorage.setItem('freebase.active', library.id);
    } finally { client.close(); }
  }, bulk);
  await page.reload();
  await page.getByRole('button', { name: 'Players', exact: true }).click();
  const stats = page.locator('.fb-statistics');
  await expect(stats).toContainText('4 games in current filter');
  await stats.getByLabel('Statistics view', { exact: true }).selectOption('events');
  await stats.getByRole('button', { name: 'Final', exact: true }).click();
  await expect(stats).toContainText('3 games in current filter');
  await expect(page.locator('.fb-game-table tbody tr')).toHaveCount(3);
  await stats.getByLabel('Statistics view', { exact: true }).selectOption('table');
  await expect(stats.locator('tbody tr').first()).toContainText('1½');
  await expect(stats.locator('tbody tr').nth(1)).toContainText('½');
  await stats.getByRole('button', { name: 'Replay B against A, round 2', exact: true }).first().click();
  await expect(page.getByLabel('Game notation')).toContainText('1/2-1/2');
  await expect(page.getByLabel('Game notation').locator('.fb-move')).toHaveCount(2);
  await page.getByRole('button', { name: 'Clear filters ×', exact: true }).click();
  await expect(stats).toContainText('4 games in current filter');
  await stats.getByLabel('Statistics view', { exact: true }).selectOption('players');
  const a = stats.locator('tbody tr').filter({ has: page.getByRole('button', { name: 'A', exact: true }) });
  await expect(a).toContainText('1 / 1 / 1'); // unfinished game is not another loss
});

for (const bulk of [false, true]) test(`player index opens exact player names in either color without matching events or longer names (${bulk ? 'native' : 'row'})`, async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('.fb-db.active')).toBeVisible();
  const counts = await page.evaluate(async (bulk) => {
    const base='/freebase/src/', {DatabaseClient}=await import(base+'database.ts'); const client=new DatabaseClient();
    try {
      const lib=await client.request('create',{name:'Player identity'});
      const games=[['Club','Ann','Bob'],['Club','Bob','Ann'],['Club','Anna','Bob'],['Ann','Some','Other'],['Club','ann','Bobby'],['Club','Bob','Annabeth']];
      await client.request('import',{db:lib.id,bulk,text:games.map(([event,w,b])=>`[Event "${event}"]\n[White "${w}"]\n[Black "${b}"]\n1.e4 e5 *`).join('\n\n')});
      const counts=[];
      for(const search of [{white:' Ann ',exactPlayers:true},{white:'Ann',black:'Bob',ignoreColors:true,exactPlayers:true},{white:'  ',black:' ',ignoreColors:true,exactPlayers:true},{headerText:'Ann'},{white:'Ann',ignoreColors:true}]) counts.push((await client.request('query',{db:lib.id,search,offset:0,limit:20})).count);
      localStorage.setItem('freebase.active',lib.id);return counts;
    }finally{client.close();}
  },bulk);
  expect(counts).toEqual([2,2,6,6,5]);
  await page.reload(); await page.getByRole('button',{name:'Players',exact:true}).click();
  const stats=page.locator('.fb-statistics');
  await stats.getByRole('button',{name:'Ann',exact:true}).click();
  await expect(page.locator('.fb-game-table tbody tr')).toHaveCount(3);
  await expect(stats).toContainText('3 games in current filter');
  await expect(page.getByLabel('Search games',{exact:true})).toHaveValue('');
  await page.getByRole('button',{name:'Filters',exact:true}).click();
  await expect(page.getByLabel('Players in either color')).toBeChecked();
  await expect(page.getByLabel('Exact player names')).toBeChecked();
  await page.getByLabel('Exact player names').uncheck();
  await expect(page.locator('.fb-game-table tbody tr')).toHaveCount(5);
  await page.getByLabel('Exact player names').check();
  await expect(page.locator('.fb-game-table tbody tr')).toHaveCount(3);
  const presets=page.locator('.fb-saved-searches');
  await presets.locator('summary').click();
  await presets.getByLabel('Search name',{exact:true}).fill('Exact Ann');
  await presets.getByRole('button',{name:'Save current search',exact:true}).click();
  await page.reload(); await page.getByRole('button',{name:'Filters',exact:true}).click();
  await presets.locator('summary').click();
  await presets.getByLabel('Saved search',{exact:true}).selectOption('Exact Ann');
  await presets.getByRole('button',{name:'Load search',exact:true}).click();
  await expect(page.getByLabel('Exact player names')).toBeChecked();
  await expect(page.locator('.fb-game-table tbody tr')).toHaveCount(3);
  // Starting another player lookup replaces the previous pair, rather than
  // accidentally searching for that player playing against themselves.
  await page.getByLabel('black',{exact:true}).fill('Bob');
  await expect(page.locator('.fb-game-table tbody tr')).toHaveCount(2);
  await page.getByRole('button',{name:'Players',exact:true}).click();
  await stats.getByRole('button',{name:'Bob',exact:true}).click();
  await expect(page.locator('.fb-game-table tbody tr')).toHaveCount(4);
  await expect(page.getByLabel('white',{exact:true})).toHaveValue('Bob');
  await expect(page.getByLabel('black',{exact:true})).toHaveValue('');
});
