import NodeCache from "node-cache";

const ttl = Number.parseInt(process.env.CACHE_TTL_SECONDS ?? "300", 10);

export const auditCache = new NodeCache({
  stdTTL: Number.isFinite(ttl) && ttl > 0 ? ttl : 300,
  checkperiod: 60,
});

export const cache = auditCache;