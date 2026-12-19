const clientsByUser = new Map();
const cleanupByResponse = new WeakMap();

const removeClient = (userId, response) => {
  const userKey = String(userId);
  const clients = clientsByUser.get(userKey);
  if (!clients) return;
  clients.delete(response);
  if (!clients.size) clientsByUser.delete(userKey);
};

const addClient = (userId, response) => {
  const userKey = String(userId);
  let clients = clientsByUser.get(userKey);
  if (!clients) {
    clients = new Set();
    clientsByUser.set(userKey, clients);
  }
  clients.add(response);

  let closed = false;
  let cleanup;
  const heartbeat = setInterval(() => {
    if (response.writableEnded || response.destroyed) {
      cleanup();
      return;
    }
    try {
      response.write(": keep-alive\n\n");
    } catch {
      cleanup();
    }
  }, 25000);
  heartbeat.unref?.();

  cleanup = () => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    removeClient(userKey, response);
    cleanupByResponse.delete(response);
  };

  cleanupByResponse.set(response, cleanup);
  response.once("close", cleanup);
  response.write("retry: 3000\n\n");
  return cleanup;
};

const hasClients = (userId) => Boolean(clientsByUser.get(String(userId))?.size);

const publishToUser = (userId, event) => {
  const clients = clientsByUser.get(String(userId));
  if (!clients?.size || !event?.type) return 0;
  const frame = "event: " + event.type + "\ndata: " + JSON.stringify(event) + "\n\n";
  let delivered = 0;
  for (const response of [...clients]) {
    try {
      if (response.writableEnded || response.destroyed) {
        cleanupByResponse.get(response)?.();
        continue;
      }
      response.write(frame);
      delivered += 1;
    } catch {
      cleanupByResponse.get(response)?.();
    }
  }
  return delivered;
};

const closeAll = () => {
  for (const clients of clientsByUser.values()) {
    for (const response of [...clients]) {
      cleanupByResponse.get(response)?.();
      if (!response.writableEnded && !response.destroyed) response.end();
    }
  }
  clientsByUser.clear();
};

module.exports = { addClient, hasClients, publishToUser, closeAll };
