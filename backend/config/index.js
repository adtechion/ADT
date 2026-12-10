import { createDocument, getDocument, updateDocument, deleteDocument } from "./firebase-worker.mjs";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const [, collection, id] = url.pathname.split("/");

    try {
      if (request.method === "POST" && collection && !id) {
        return Response.json(await createDocument(env, collection, await request.json()), { status: 201 });
      }
      if (request.method === "GET" && collection && id) {
        const doc = await getDocument(env, collection, id);
        return doc ? Response.json(doc) : Response.json({ error: "Not found" }, { status: 404 });
      }
      if (request.method === "PATCH" && collection && id) {
        const doc = await updateDocument(env, collection, id, await request.json());
        return doc ? Response.json(doc) : Response.json({ error: "Not found" }, { status: 404 });
      }
      if (request.method === "DELETE" && collection && id) {
        return Response.json(await deleteDocument(env, collection, id));
      }
      return Response.json({ error: "Bad request" }, { status: 400 });
    } catch (err) {
      return Response.json({ error: err.message }, { status: 500 });
    }
  }
};