import ws, { WebSocket } from "ws";
import http from "http";

/** Every open connection, with the rooms it subscribed to. */
const clients = new Map<WebSocket, Set<string>>();

/** Room names a client may subscribe to, so a connection can't grow an unbounded set. */
const ROOM_NAME = /^[a-z]+:[A-Za-z0-9_-]{1,64}$/;
const MAX_ROOMS_PER_CLIENT = 10;

/** A client message: `{"subscribe": "karaoke:ABC234"}` or `{"unsubscribe": ...}`. Others are ignored. */
const handleMessage = (rooms: Set<string>, raw: ws.RawData) => {
  let message: { subscribe?: unknown; unsubscribe?: unknown };
  try {
    message = JSON.parse(raw.toString());
  } catch {
    return;
  }
  if (typeof message?.subscribe === "string" && ROOM_NAME.test(message.subscribe) && rooms.size < MAX_ROOMS_PER_CLIENT)
    rooms.add(message.subscribe);
  if (typeof message?.unsubscribe === "string") rooms.delete(message.unsubscribe);
};

export class WebSocketServer {
  constructor(server: http.Server) {
    const wss = new ws.Server({ server: server });
    wss.on("connection", function (socket) {
      const rooms = new Set<string>();
      clients.set(socket, rooms);
      socket.on("message", (raw) => handleMessage(rooms, raw));
      socket.on("close", function () {
        clients.delete(socket);
      });
    });
  }

  /** Sends to every connection. */
  public broadcast(topic: string, data: object) {
    const json = JSON.stringify({ topic: topic, data: data });
    clients.forEach((_rooms, client) => client.send(json));
  }

  /** Sends only to connections that subscribed to `room`. */
  public sendToRoom(room: string, topic: string, data: object) {
    const json = JSON.stringify({ topic: topic, data: data });
    clients.forEach((rooms, client) => {
      if (rooms.has(room)) client.send(json);
    });
  }
}
