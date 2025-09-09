const express = require('express');
const { Worker } = require('worker_threads');
const path = require('path');
const cron = require('node-cron');
const axios = require('axios');
require('dotenv').config()

const app = express();
app.use(express.json());

class ProxyTesterServer {
    constructor() {
        this.isRunning = false;
        this.worker = null;
        this.cronJob = null;

        // تنظیمات
        this.config = {
            apiKey: process.env.PROXY_API_KEY || '14vamdyyof&pack=2&clean&fast',
            maxResponseTime: parseInt(process.env.MAX_PROXY_RESPONSE_TIME) || 400,
            concurrency: parseInt(process.env.PROXY_TEST_CONCURRENCY) || 50,
            timeout: parseInt(process.env.PROXY_TEST_TIMEOUT) || 5000,
            testUrl: process.env.PROXY_TEST_URL || 'https://my.account.sony.com',
            backendUrl: process.env.BACKEND_URL || 'https://blinto.sbs' // سرور بکند
        };

        this.stats = {
            lastUpdate: null,
            nextUpdate: null,
            totalProxies: 0,
            activeProxies: 0,
            isUpdating: false,
            lastError: null
        };

        console.log('🌐 ProxyTesterServer initialized');
    }

    start() {
        if (this.isRunning) {
            console.log('⚠️ ProxyTesterServer is already running');
            return;
        }

        this.isRunning = true;
        console.log('🚀 Starting ProxyTesterServer...');

        // شروع فوری
        this.triggerUpdate();

        // تنظیم cron job برای اجرا در دقیقه 0 و 15 هر ساعت
        this.cronJob = cron.schedule('0,30 * * * *', () => {
            const now = new Date();
            console.log(`⏰ Scheduled proxy update triggered at: ${now.toLocaleString('fa-IR')}`);
            this.triggerUpdate();
        }, {
            scheduled: true,
            timezone: "Asia/Tehran"
        });

        this.calculateNextUpdate();
        console.log(`✅ ProxyTesterServer started`);
    }

    stop() {
        if (!this.isRunning) return;

        this.isRunning = false;
        console.log('🛑 Stopping ProxyTesterServer...');

        if (this.cronJob) {
            this.cronJob.stop();
            this.cronJob.destroy();
            this.cronJob = null;
        }

        if (this.worker) {
            this.worker.terminate();
            this.worker = null;
        }

        console.log('✅ ProxyTesterServer stopped');
    }

    calculateNextUpdate() {
        const now = new Date();
        const currentMinute = now.getMinutes();
        const currentHour = now.getHours();

        let nextHour = currentHour;
        let nextMinute;

        if (currentMinute < 15) {
            nextMinute = 15;
        } else {
            nextMinute = 0;
            nextHour = (currentHour + 1) % 24;
        }

        const nextUpdate = new Date();
        nextUpdate.setHours(nextHour, nextMinute, 0, 0);

        if (nextUpdate <= now) {
            nextUpdate.setDate(nextUpdate.getDate() + 1);
        }

        this.stats.nextUpdate = nextUpdate;
    }

    async triggerUpdate() {
        if (this.stats.isUpdating) {
            console.log('⚠️ Proxy update already in progress, skipping...');
            return;
        }

        try {
            const now = new Date();
            console.log(`🔄 Starting scheduled proxy update at: ${now.toLocaleString('fa-IR')}`);

            this.stats.isUpdating = true;
            this.stats.lastError = null;

            await this.updateProxies();

        } catch (error) {
            console.error('❌ Proxy update failed:', error);
            this.stats.lastError = error.message;
        } finally {
            this.stats.isUpdating = false;
            this.stats.lastUpdate = new Date();
            this.calculateNextUpdate();

            console.log(`📅 Next proxy update scheduled for: ${this.stats.nextUpdate?.toLocaleString('fa-IR')}`);
        }
    }

    async updateProxies() {
        return new Promise((resolve, reject) => {
            console.log('🌐 Starting proxy fetch and test...');

            // ایجاد worker thread
            this.worker = new Worker(path.join(__dirname, 'proxyWorker.js'), {
                workerData: {
                    config: this.config
                }
            });

            this.worker.on('message', async (message) => {
                try {
                    if (message.type === 'progress') {
                        console.log(`📊 Progress: ${message.tested}/${message.total} (${message.working} working)`);

                    } else if (message.type === 'completed') {
                        console.log(`✅ Testing completed: ${message.workingProxies.length} working proxies found`);

                        // ارسال پروکسی‌ها به سرور بکند
                        await this.sendProxiesToBackend(message.workingProxies);

                        this.stats.totalProxies = message.total || 0;
                        this.stats.activeProxies = message.workingProxies.length;

                        this.worker = null;
                        resolve();

                    } else if (message.type === 'error') {
                        console.error('❌ Worker error:', message.error);
                        this.worker = null;
                        reject(new Error(message.error));
                    }
                } catch (error) {
                    console.error('❌ Error processing worker message:', error);
                    reject(error);
                }
            });

            this.worker.on('error', (error) => {
                console.error('❌ Worker thread error:', error);
                this.worker = null;
                reject(error);
            });

            this.worker.on('exit', (code) => {
                if (code !== 0) {
                    console.error(`❌ Worker stopped with exit code ${code}`);
                    this.worker = null;
                    reject(new Error(`Worker stopped with exit code ${code}`));
                }
            });
        });
    }

    // ارسال پروکسی‌ها به سرور بکند
    async sendProxiesToBackend(workingProxies) {
        try {
            console.log(`📤 Sending ${workingProxies.length} proxies to backend...`);

            // مرتب‌سازی پروکسی‌ها بر اساس سرعت
            const sortedProxies = workingProxies
                .filter(proxy => proxy.host && proxy.port)
                .sort((a, b) => (a.responseTime || 9999) - (b.responseTime || 9999))
                .map(proxy => {
                    return {
                        host: proxy.host,
                        port: parseInt(proxy.port),
                        username: proxy.username || null,
                        password: proxy.password || null,
                        protocol: proxy.protocol || 'http',
                        responseTime: proxy.responseTime || null,
                        status: 'active',
                        source: 'api',
                        testedAt: new Date().toISOString()
                    }
                }).slice(0, 5000);

            // ارسال به backend
            const response = await axios.post(`${this.config.backendUrl}/api/proxies/new/update`, {
                proxies: sortedProxies,
                metadata: {
                    totalTested: this.stats.totalProxies,
                    workingCount: sortedProxies.length,
                    testDate: new Date().toISOString(),
                    source: 'proxy-tester-server'
                }
            }, {
                timeout: 30000,
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${process.env.BACKEND_API_KEY || 'default-key'}`
                }
            });

            if (response.status === 200) {
                console.log(`✅ Successfully sent ${sortedProxies.length} proxies to backend`);
                console.log(`📊 Backend response:`, response.data);
            } else {
                throw new Error(`Backend returned status ${response.status}`);
            }

        } catch (error) {
            console.error('❌ Error sending proxies to backend:', error.message);

            if (error.response) {
                console.error('❌ Backend error response:', error.response.data);
            }

            throw error;
        }
    }

    getStatus() {
        return {
            isRunning: this.isRunning,
            isUpdating: this.stats.isUpdating,
            lastUpdate: this.stats.lastUpdate,
            nextUpdate: this.stats.nextUpdate,
            lastError: this.stats.lastError,
            stats: {
                total: this.stats.totalProxies,
                active: this.stats.activeProxies,
                successRate: this.stats.totalProxies > 0 ?
                    Math.round((this.stats.activeProxies / this.stats.totalProxies) * 100) : 100
            },
            config: {
                maxResponseTime: this.config.maxResponseTime,
                concurrency: this.config.concurrency,
                timeout: this.config.timeout,
                backendUrl: this.config.backendUrl,
                schedule: 'Every 30 minutes (:00 and :30)'
            },
            workerStatus: this.worker ? 'running' : 'stopped'
        };
    }
}

// ایجاد instance
const proxyTester = new ProxyTesterServer();

// API Routes
app.get('/status', (req, res) => {
    res.json(proxyTester.getStatus());
});

app.post('/manual-update', async (req, res) => {
    try {
        console.log('🔧 Manual update triggered via API');
        await proxyTester.triggerUpdate();
        res.json({
            success: true,
            message: 'Manual update completed',
            timestamp: new Date().toISOString()
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message,
            timestamp: new Date().toISOString()
        });
    }
});

app.get('/health', (req, res) => {
    res.json({
        status: 'ok',
        uptime: process.uptime(),
        timestamp: new Date().toISOString()
    });
});

// شروع سرور
const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
    console.log(`🚀 Proxy Tester Server running on port ${PORT}`);
    proxyTester.start();
});

// مدیریت خروج
process.on('SIGINT', () => {
    console.log('🛑 Shutting down...');
    proxyTester.stop();
    process.exit(0);
});

process.on('SIGTERM', () => {
    console.log('🛑 Shutting down...');
    proxyTester.stop();
    process.exit(0);
});