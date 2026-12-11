import { GameDatabase } from './database';
import { ElectronDatabasePort } from './database-port';

describe('the desktop port', () => {
  it('lets the event loop run during a long run of reads', async () => {
    const port = new ElectronDatabasePort(new GameDatabase(':memory:'));
    let served = false;
    setImmediate(() => (served = true));
    for (let query = 0; query < 60; query += 1) await port.get('SELECT 1');
    expect(served).toBe(true);
    await port.close();
  });
});
