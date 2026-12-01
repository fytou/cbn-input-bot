const dns = require('dns');
dns.setDefaultResultOrder('ipv4first');
require('dotenv').config();
const { startBot } = require('./src/bot');

console.log('====================================');
console.log('🤖 CBN Sales Order & BA Digital Bot');
console.log('====================================');

startBot();
