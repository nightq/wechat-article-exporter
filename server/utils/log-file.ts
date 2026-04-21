import fs from 'node:fs';
import path from 'node:path';

// 使用绝对路径，不依赖 __dirname
const logDir = path.resolve(process.cwd(), '.data');

// 写入日志文件
export function logToFile(message: string) {
  try {
    if (!fs.existsSync(logDir)) {
      fs.mkdirSync(logDir, { recursive: true });
    }

    const logFilePath = path.resolve(logDir, 'request.log');
    const timestamp = new Date().toISOString();
    const logEntry = `[${timestamp}] [请求] ${message}\n`;
    fs.appendFileSync(logFilePath, logEntry, 'utf8');
  } catch (e) {
    // 忽略日志写入错误
    console.error('写入日志文件失败:', e);
  }
}
