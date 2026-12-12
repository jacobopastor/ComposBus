import { APP_CONFIG } from '../config.js';
import { SantiagoProvider } from './santiago.js';

export const providers = Object.freeze({
  santiago: new SantiagoProvider()
});

export function getActiveProvider() {
  const id = APP_CONFIG.activeProvider;
  return id ? providers[id] || null : null;
}

