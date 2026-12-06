import http from "http";
import { AddressInfo } from "net";
import WebSocket from "ws";
import { WebSocketServer } from "@root/websockets";

let server: http.Server;
let wss: WebSocketServer;
let url: string;
const sockets: WebSocket[] = [];

beforeAll(async () => {
  server = http.createServer();
  wss = new WebSocketServer(server);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/ws`;
});

afterAll(async () => {
  sockets.forEach((s) => s.terminate());
  await new Promise((resolve) => server.close(resolve));
});

/** A connected client that collects the topics it receives. */
const connect = async () => {
  const socket = new WebSocket(url);
  sockets.push(socket);
  const received: string[] = [];
  socket.on("message", (raw) => received.push(JSON.parse(raw.toString()).topic));
  await new Promise((resolve) => socket.once("open", resolve));
  return { socket, received };
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

it("sends room topics only to subscribers, and broadcasts to everyone", async () => {
  const inRoom = await connect();
  const outside = await connect();
  inRoom.socket.send(JSON.stringify({ subscribe: "karaoke:ABC234" }));
  outside.socket.send(JSON.stringify({ subscribe: "karaoke:XYZ789" }));
  outside.socket.send("not json");
  await settle();

  wss.sendToRoom("karaoke:ABC234", "karaoke_room", { code: "ABC234" });
  wss.broadcast("new_post", {});
  await settle();
  expect(inRoom.received).toEqual(["karaoke_room", "new_post"]);
  expect(outside.received).toEqual(["new_post"]);

  inRoom.socket.send(JSON.stringify({ unsubscribe: "karaoke:ABC234" }));
  await settle();
  wss.sendToRoom("karaoke:ABC234", "karaoke_room", { code: "ABC234" });
  await settle();
  expect(inRoom.received).toEqual(["karaoke_room", "new_post"]);
});
