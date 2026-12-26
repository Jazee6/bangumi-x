// bun test 下 import.meta.env.DEV 为 true，API 基址会落到本地开发地址；测试统一使用线上的 /api 前缀（ADR 0022）。
process.env.VITE_SERVER_URL ??= "https://bgmx.jaze.top/api";
