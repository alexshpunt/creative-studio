// Listens on a free port of this computer, for Circus: the first line of the output is the address, and the end of the input
// is the end of Circus.
import {createServer} from 'node:http';
import {once} from 'node:events';

/** answer(request, response) gets only the requests that name this server, so a page with a name of its own cannot read it. */
export async function serve(answer) {
  let address;
  const server = createServer((request, response) => {
    if (`http://${request.headers.host}` !== address) return response.writeHead(403).end();
    response.setHeader('Cache-Control','no-store');
    answer(request,response);
  }).listen(0,'127.0.0.1');
  await once(server,'listening');
  address = `http://localhost:${server.address().port}`;
  process.stdin.resume().once('end',() => process.exit());
  return {address,announce:() => console.log(address)};
}
