module.exports = {
  apps: [
    {
      name: "proxy-tester-server",
      script: "./server.js",
      interpreter: "node",
      watch: false,
      autorestart: true,
      max_memory_restart: "500M",
      env: {
        NODE_ENV: "production",
        PORT: 3001,
        BACKEND_URL: "https://blinto.sbs",
        BACKEND_API_KEY: "u06Q8t8wYa4zeCwGytBxf6PAP8dhz",
        PROXY_API_KEY: "14vamdyyof&pack=2&clean&fast",
        MAX_PROXY_RESPONSE_TIME: 400,
        PROXY_TEST_CONCURRENCY: 50,
        PROXY_TEST_TIMEOUT: 5000,
        PROXY_TEST_URL: "https://my.account.sony.com"
      }
    }
  ]
};