import { mockApi } from './mock';
import { realApi } from './realApi';

/** 真实实现与 mock 必须保持同一套方法签名，页面只依赖 `api`。 */
export type ApiClient = typeof mockApi;

/**
 * 直接比较构建期注入的 VITE_API_URL 字面量，Rollup 才能折叠分支并整块剔除 mock；
 * 通过 config 的布尔常量间接判断时 mock.ts 仍会被保留进生产主包。
 */
export const api: ApiClient = import.meta.env.VITE_API_URL ? realApi : mockApi;
