const dns = require('dns');
const net = require('net');
dns.setDefaultResultOrder('ipv4first');
if (typeof net.setDefaultAutoSelectFamily === 'function') {
  net.setDefaultAutoSelectFamily(false);
}
require('dotenv').config();
const { startBot } = require('./src/bot');

console.log('====================================');
console.log('🤖 CBN Sales Order & BA Digital Bot');
console.log('====================================');

startBot();
