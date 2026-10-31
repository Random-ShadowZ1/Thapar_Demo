/**
 * Fault Injection HTTP Proxy for Distributed Reliability Testing
 * BIOS PS05 Specification - Fault Injection & Resilience Testing
 * 
 * Supports deterministic network failures:
 * - Request timeout / socket drop
 * - Dropped response (server commits, acknowledgment lost)
 * - Temporary backend unavailability (HTTP 503)
 * - Artificial delivery delays
 * - Concurrent / duplicate delivery
 */

import http from 'node:http';

export type FaultType =
  | 'DROP_REQUEST'
  | 'DROP_RESPONSE'
  | 'HTTP_503'
  | 'DELAY'
  | 'DUPLICATE_FORWARD';

export interface FaultRule {
  id: string;
  pathPattern: RegExp | string;
  faultType: FaultType;
  delayMs?: number;
  remainingHits: number;
  onTrigger?: () => void;
}

export class FaultInjectionProxy {
  private targetHost: string;
  private targetPort: number;
  private proxyServer: http.Server | null = null;
  private port: number = 0;
  private activeRules: FaultRule[] = [];

  constructor(targetPort: number, targetHost: string = '127.0.0.1') {
    this.targetPort = targetPort;
    this.targetHost = targetHost;
  }

  async start(): Promise<number> {
    return new Promise((resolve, reject) => {
      this.proxyServer = http.createServer((clientReq, clientRes) => {
        this.handleRequest(clientReq, clientRes);
      });

      this.proxyServer.listen(0, '127.0.0.1', () => {
        const address = this.proxyServer!.address() as { port: number };
        this.port = address.port;
        resolve(this.port);
      });

      this.proxyServer.on('error', reject);
    });
  }

  async stop(): Promise<void> {
    return new Promise((resolve) => {
      if (this.proxyServer) {
        this.proxyServer.close(() => resolve());
      } else {
        resolve();
      }
    });
  }

  getPort(): number {
    return this.port;
  }

  getUrl(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  /**
   * Registers a deterministic fault rule for a matching endpoint path.
   */
  addRule(rule: Omit<FaultRule, 'id'> & { id?: string }): string {
    const id = rule.id || `rule_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    this.activeRules.push({
      ...rule,
      id,
    });
    return id;
  }

  clearRules(): void {
    this.activeRules = [];
  }

  private handleRequest(clientReq: http.IncomingMessage, clientRes: http.ServerResponse): void {
    const url = clientReq.url || '/';

    // Find first matching active rule
    const ruleIndex = this.activeRules.findIndex((rule) => {
      if (rule.remainingHits <= 0) return false;
      if (typeof rule.pathPattern === 'string') {
        return url.includes(rule.pathPattern);
      }
      return rule.pathPattern.test(url);
    });

    if (ruleIndex !== -1) {
      const rule = this.activeRules[ruleIndex];
      rule.remainingHits--;
      if (rule.onTrigger) rule.onTrigger();

      // Execute Fault
      switch (rule.faultType) {
        case 'DROP_REQUEST':
          // Destroy client connection immediately without forwarding
          clientReq.destroy(new Error('FAULT_INJECTED_REQUEST_DROP'));
          return;

        case 'HTTP_503':
          // Return simulated Service Unavailable
          clientRes.writeHead(503, { 'Content-Type': 'application/json' });
          clientRes.end(
            JSON.stringify({
              success: false,
              error: { code: 'TEMPORARILY_UNAVAILABLE', message: 'Fault injection: Simulated 503.' },
            })
          );
          return;

        case 'DELAY':
          setTimeout(() => {
            this.forwardToTarget(clientReq, clientRes, false);
          }, rule.delayMs || 300);
          return;

        case 'DROP_RESPONSE':
          // Forward to target so backend commits, then drop the response back to client!
          this.forwardToTarget(clientReq, clientRes, true);
          return;

        case 'DUPLICATE_FORWARD':
          // Duplicate forwarding handled inside forwardToTarget
          this.forwardToTarget(clientReq, clientRes, false, true);
          return;
      }
    }

    // Default: normal forwarding
    this.forwardToTarget(clientReq, clientRes, false);
  }

  private forwardToTarget(
    clientReq: http.IncomingMessage,
    clientRes: http.ServerResponse,
    dropResponse: boolean,
    duplicate: boolean = false
  ): void {
    const chunks: Buffer[] = [];

    clientReq.on('data', (chunk) => chunks.push(chunk));
    clientReq.on('end', () => {
      const body = Buffer.concat(chunks);

      const sendRequest = (isDuplicateAttempt: boolean) => {
        const options: http.RequestOptions = {
          hostname: this.targetHost,
          port: this.targetPort,
          path: clientReq.url,
          method: clientReq.method,
          headers: {
            ...clientReq.headers,
            host: `${this.targetHost}:${this.targetPort}`,
            'content-length': body.length,
          },
        };

        const targetReq = http.request(options, (targetRes) => {
          if (dropResponse && !isDuplicateAttempt) {
            // Sever client response socket mid-stream or before sending bytes
            targetReq.destroy();
            clientRes.destroy(new Error('FAULT_INJECTED_RESPONSE_DROP'));
            return;
          }

          if (!isDuplicateAttempt) {
            clientRes.writeHead(targetRes.statusCode || 200, targetRes.headers);
            targetRes.pipe(clientRes);
          }
        });

        targetReq.on('error', (err) => {
          if (!clientRes.headersSent && !dropResponse && !isDuplicateAttempt) {
            clientRes.writeHead(502, { 'Content-Type': 'application/json' });
            clientRes.end(JSON.stringify({ error: err.message }));
          }
        });

        targetReq.write(body);
        targetReq.end();
      };

      // Send primary request
      sendRequest(false);

      // If duplicate forwarding requested, send second parallel request
      if (duplicate) {
        sendRequest(true);
      }
    });
  }
}

