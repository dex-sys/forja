// What a page taken over by hostile code could use to send out what it shows (#240): what the CSP and
// Electron's `webRequest` do not see. Two servers of this computer wait for it.
import { createSocket } from 'node:dgram';
import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { expect, projectOpen, test } from './helpers';

test('nothing leaves the window: no WebRTC, no names looked up, no downloads', async ({ launch }) => {
  const heard: string[] = [];
  const udp = createSocket('udp4', () => heard.push('udp'));
  udp.bind(0, '0.0.0.0');
  await once(udp, 'listening');
  const tcp = createServer((socket) => {
    heard.push('tcp');
    socket.destroy();
  }).listen(0, '0.0.0.0');
  await once(tcp, 'listening');
  try {
    const { app, page } = await launch();
    await projectOpen(page);
    expect(await app.evaluate(({ app: main }) => main.commandLine.getSwitchValue('host-resolver-rules'))).toBe(
      'MAP * ~NOTFOUND',
    );
    await app.evaluate(({ session }) => {
      const downloads: boolean[] = [];
      Object.assign(globalThis, { downloads });
      // After Forja's own: it has been refused by then.
      session.defaultSession.on('will-download', (event) => downloads.push(event.defaultPrevented));
    });
    const ports = { stun: udp.address().port, turn: (tcp.address() as AddressInfo).port };
    await page.evaluate(async ({ stun, turn }) => {
      const at = '127.0.0.1';
      const peer = new RTCPeerConnection({
        iceServers: [
          { urls: `stun:${at}:${String(stun)}` },
          { urls: `turn:${at}:${String(turn)}?transport=tcp`, username: 'what-it-shows', credential: 'x' },
        ],
      });
      peer.createDataChannel('x');
      await peer.setLocalDescription(await peer.createOffer());
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob(['x']));
      link.download = 'forja-update.sh';
      link.click();
      // As long as it takes to try each of them.
      await new Promise((done) => setTimeout(done, 4_000));
      peer.close();
    }, ports);
    expect(heard).toEqual([]);
    expect(await app.evaluate(() => (globalThis as unknown as { downloads: boolean[] }).downloads)).toEqual([true]);
  } finally {
    udp.close();
    tcp.close();
  }
});
