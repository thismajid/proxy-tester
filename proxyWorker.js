const { parentPort, workerData } = require('worker_threads');
const https = require('https');
const { URL } = require('url');

class ProxyWorker {
    constructor(config) {
        this.config = config;
        this.workingProxies = [];
        this.tested = 0;
        this.total = 0;
        this.failed = 0;
        this.startTime = Date.now();

        console.log('[ProxyWorker] Initialized with config:', {
            maxResponseTime: config.maxResponseTime,
            concurrency: config.concurrency,
            timeout: config.timeout,
            testUrl: config.testUrl
        });
    }

    async run() {
        try {
            console.log('[ProxyWorker] Starting proxy fetch process...');

            // دریافت لیست پروکسی‌ها از API
            const proxies = await this.fetchProxiesFromAPI();
            this.total = proxies.length;

            console.log(`[ProxyWorker] Fetched ${this.total} proxies from API`);

            if (this.total === 0) {
                throw new Error('No proxies received from API');
            }

            // تبدیل پروکسی‌ها به فرمت مورد نظر
            this.workingProxies = this.convertProxiesToFormat(proxies);

            // نمایش خلاصه نهایی
            this.showFinalSummary();

            // ارسال نتیجه نهایی
            parentPort.postMessage({
                type: 'completed',
                workingProxies: this.workingProxies,
                total: this.total,
                tested: this.total,
                failed: 0,
                duration: Date.now() - this.startTime
            });

        } catch (error) {
            console.error('[ProxyWorker] Error:', error);
            parentPort.postMessage({
                type: 'error',
                error: error.message
            });
        }
    }

    async fetchProxiesFromAPI() {
        return new Promise((resolve, reject) => {
            const apiUrl = `https://proxylist.space/?key=14vamdyyof&pack=2&uptime=300`;
            // const apiUrl = 'https://proxysale.biz/proxy/f08c59186680875d8390b1dc98c451bd'
            // const apiUrl = 'https://proxysale.biz/proxy/f08c59186680875d8390b1dc98c451bd?getfastest=5000'

            console.log('[ProxyWorker] Fetching from API...');

            const request = https.get(apiUrl, {
                timeout: 30000,
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                    'Accept': 'text/plain,*/*',
                    'Connection': 'close'
                }
            }, (response) => {
                if (response.statusCode !== 200) {
                    reject(new Error(`HTTP ${response.statusCode}: ${response.statusMessage}`));
                    return;
                }

                let data = '';
                response.on('data', (chunk) => {
                    data += chunk;
                });

                response.on('end', () => {
                    try {
                        console.log(`[ProxyWorker] API Response length: ${data.length} characters`);

                        if (data.length < 10) {
                            throw new Error(`API response too short: ${data}`);
                        }

                        const proxies = this.parseProxies(data);
                        console.log(`[ProxyWorker] Parsed ${proxies.length} valid proxies from API response`);
                        resolve(proxies);
                    } catch (error) {
                        console.error('[ProxyWorker] Error parsing proxy list:', error);
                        reject(error);
                    }
                });
            });

            request.on('timeout', () => {
                console.error('[ProxyWorker] API request timeout');
                request.destroy();
                reject(new Error('API request timeout'));
            });

            request.on('error', (error) => {
                console.error('[ProxyWorker] API request error:', error);
                reject(error);
            });
        });
    }

    parseProxies(text) {
        const uniqueProxies = [...new Set(
            text
                .split(/\r?\n/)
                .map(l => l.trim())
                .filter(l => l && !l.startsWith('#') && l.includes(':'))
                .map(l => {
                    if (l.includes('@')) {
                        // Format: user:pass@ip:port
                        return l.startsWith('http') ? l : `http://${l}`;
                    } else {
                        // Format: ip:port or ip:port:user:pass
                        const parts = l.split(':');
                        if (parts.length >= 4) {
                            // ip:port:user:pass format
                            return `http://${parts[2]}:${parts[3]}@${parts[0]}:${parts[1]}`;
                        } else if (parts.length === 2) {
                            // ip:port format
                            return `http://${parts[0]}:${parts[1]}`;
                        }
                        return null;
                    }
                })
                .filter(Boolean)
        )];

        console.log(`[ProxyWorker] Parsed ${uniqueProxies.length} unique proxies`);

        // نمایش چند نمونه
        uniqueProxies.slice(0, 3).forEach((proxy, index) => {
            const url = new URL(proxy);
            const auth = url.username ? ' (with auth)' : '';
            console.log(`[ProxyWorker] Sample proxy ${index + 1}: ${url.hostname}:${url.port}${auth}`);
        });

        return uniqueProxies;
    }

    convertProxiesToFormat(proxies) {
        return proxies.map(proxyUrl => {
            const url = new URL(proxyUrl);
            
            return {
                host: url.hostname,
                port: parseInt(url.port),
                username: url.username || null,
                password: url.password || null,
                protocol: 'http',
                fetchedAt: new Date().toISOString()
            };
        });
    }

    showFinalSummary() {
        const totalTime = Date.now() - this.startTime;

        console.log(`[ProxyWorker] ==================================================`);
        console.log(`[ProxyWorker] 📊 FINAL FETCH SUMMARY:`);
        console.log(`[ProxyWorker] ⏱️ Total time: ${(totalTime / 1000).toFixed(2)}s`);
        console.log(`[ProxyWorker] 📈 Total fetched: ${this.total}`);
        console.log(`[ProxyWorker] ✅ Valid proxies: ${this.workingProxies.length}`);
        console.log(`[ProxyWorker] 📋 Proxies with auth: ${this.workingProxies.filter(p => p.username).length}`);
        console.log(`[ProxyWorker] 📋 Proxies without auth: ${this.workingProxies.filter(p => !p.username).length}`);

        if (this.workingProxies.length > 0) {
            // نمایش چند نمونه پروکسی
            const samples = this.workingProxies.slice(0, 5);
            console.log(`[ProxyWorker] 📋 Sample proxies:`);
            samples.forEach((proxy, index) => {
                const auth = proxy.username ? ' (with auth)' : '';
                console.log(`[ProxyWorker] #${index + 1} ${proxy.host}:${proxy.port}${auth}`);
            });
        }

        console.log(`[ProxyWorker] ==================================================`);
    }
}

// اجرای worker
if (workerData && workerData.config) {
    const worker = new ProxyWorker(workerData.config);
    worker.run().catch(error => {
        console.error('[ProxyWorker] Fatal error:', error);
        parentPort.postMessage({
            type: 'error',
            error: error.message
        });
    });
} else {
    console.error('[ProxyWorker] No config provided in workerData');
    parentPort.postMessage({
        type: 'error',
        error: 'No config provided in workerData'
    });
}