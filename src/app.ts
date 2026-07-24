import "dotenv/config";
import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { requestLoggerMiddleware, logger } from './middleware/requestLogger.js';
import { rateLimiter } from "./middleware/rateLimiter.js";
import { validateUrl } from './middleware/validateUrl.js';
import { cache } from './services/cache.js';
import { auditUrl } from './services/auditor.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

app.use(express.json());
app.use(requestLoggerMiddleware);
app.use(express.static(path.join(__dirname, '../public')));

app.get('/api/audit', rateLimiter, validateUrl, async (req: Request, res: Response, next: NextFunction) => {
	const targetUrl = req.query.url as string;
	const requestId = req.headers['x-request-id'] as string;
	const cacheKey = `audit:${targetUrl}`;

	try {
		const cachedResult = cache.get(cacheKey);
		if (cachedResult) {
			logger.info({ requestId, targetUrl, cacheHit: true }, 'Serving from cache');
			return res.status(200).json({ cached: true, data: cachedResult });
		}

		logger.info({ requestId, targetUrl, cacheHit: false }, 'Auditing URL');
		const result = await auditUrl(targetUrl);
		cache.set(cacheKey, result);
		return res.status(200).json({ cached: false, data: result });
	} catch (error: any) {
		logger.error({ requestId, targetUrl, error: error.message }, 'Audit failed');

		if (error.code === 'ECONNABORTED') {
			return res.status(504).json({
				error: {
					code: 'REQUEST_TIMEOUT',
					message: `Target URL failed to respond within ${process.env.AUDIT_TIMEOUT_MS || 5000}ms.`,
					requestId,
				},
			});
		}

		return res.status(502).json({
			error: { code: 'BAD_GATEWAY', message: 'Unable to reach the specified URL.', requestId },
		});
	}
});

app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
	const requestId = req.headers['x-request-id'] as string;
	logger.error({ requestId, err }, 'Unhandled Internal Error');
	res.status(500).json({
		error: { code: 'INTERNAL_SERVER_ERROR', message: 'An unexpected internal error occurred.', requestId },
	});
});

export { app };
export default app;
