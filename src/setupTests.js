import '@testing-library/jest-dom';
import { vi } from 'vitest';

// Compatibility shim for tests written against Jest's global API.
globalThis.jest = vi;
