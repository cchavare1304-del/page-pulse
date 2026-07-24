import axios from 'axios';
import pLimit from 'p-limit';

const limit = pLimit(5);
const AUDIT_TIMEOUT_MS = parseInt(process.env.AUDIT_TIMEOUT_MS || '5000', 10);

export interface AuditResult {
  url: string;
  statusCode: number;
  responseTimeMs: number;
  timestamp: string;
}

export const auditUrl = async (targetUrl: string): Promise<AuditResult> => {
  return limit(async () => {
    const startTime = Date.now();
    
    const response = await axios.get(targetUrl, {
      timeout: AUDIT_TIMEOUT_MS,
      headers: { 'User-Agent': 'PagePulse-Auditor/1.0' },
      validateStatus: () => true,
    });

    const responseTimeMs = Date.now() - startTime;

    return {
      url: targetUrl,
      statusCode: response.status,
      responseTimeMs,
      timestamp: new Date().toISOString(),
    };
  });
};