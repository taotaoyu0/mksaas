import { routing } from '@/i18n/routing';
import type { Locale } from 'next-intl';

/**
 * 项目在 Vercel 上的正式生产域名（canonical URL）。
 *
 * 用作最后兜底：当 Vercel 构建/运行时未能注入 NEXT_PUBLIC_BASE_URL、
 * VERCEL_PROJECT_PRODUCTION_URL、VERCEL_URL 时，metadata / canonical /
 * sitemap / 邮件链接仍然指向正式域名，而不是 localhost。
 *
 * 优先级：
 * 1. NEXT_PUBLIC_BASE_URL（显式配置，最高优先级，可在 Vercel 面板覆盖）
 * 2. VERCEL_PROJECT_PRODUCTION_URL（Vercel 生产域名）
 * 3. VERCEL_URL（Vercel 预览部署域名）
 * 4. PRODUCTION_URL（Vercel 环境下的固定生产域名兜底）
 * 5. localhost + PORT（仅本地开发）
 */
const PRODUCTION_URL = 'https://mksaas-gules.vercel.app';

function resolveBaseUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_BASE_URL?.trim();
  if (explicit) {
    return explicit.replace(/\/+$/, '');
  }

  const vercelProduction = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercelProduction) {
    return `https://${vercelProduction}`;
  }

  const vercelDeployment = process.env.VERCEL_URL?.trim();
  if (vercelDeployment) {
    return `https://${vercelDeployment}`;
  }

  // 在 Vercel 上运行但没有解析到任何 URL 环境变量时，使用固定的生产域名，
  // 避免 canonical / og:image / sitemap 落到 localhost。
  if (process.env.VERCEL === '1') {
    return PRODUCTION_URL;
  }

  return `http://localhost:${process.env.PORT ?? 3000}`;
}

const baseUrl = resolveBaseUrl();

/**
 * Get the base URL of the application
 */
export function getBaseUrl(): string {
  return baseUrl;
}

/**
 * Check if the locale should be appended to the URL
 */
export function shouldAppendLocale(locale?: Locale | null): boolean {
  return !!locale && locale !== routing.defaultLocale && locale !== 'default';
}

/**
 * Get the URL of the application with the locale appended
 */
export function getUrlWithLocale(url: string, locale?: Locale | null): string {
  return shouldAppendLocale(locale)
    ? `${baseUrl}/${locale}${url}`
    : `${baseUrl}${url}`;
}

/**
 * Adds locale to the callbackURL parameter in authentication URLs
 *
 * Example:
 * Input: http://localhost:3000/api/auth/reset-password/token?callbackURL=/auth/reset-password
 * Output: http://localhost:3000/api/auth/reset-password/token?callbackURL=/zh/auth/reset-password
 *
 * Input: http://localhost:3000/api/auth/verify-email?token=eyJhbGciOiJIUzI1NiJ9&callbackURL=/dashboard
 * Output: http://localhost:3000/api/auth/verify-email?token=eyJhbGciOiJIUzI1NiJ9&callbackURL=/zh/dashboard
 *
 * @param url - The original URL with callbackURL parameter
 * @param locale - The locale to add to the callbackURL
 * @returns The URL with locale added to callbackURL if necessary
 */
export function getUrlWithLocaleInCallbackUrl(
  url: string,
  locale: Locale
): string {
  // If we shouldn't append locale, return original URL
  if (!shouldAppendLocale(locale)) {
    return url;
  }

  try {
    // Parse the URL
    const urlObj = new URL(url);

    // Check if there's a callbackURL parameter
    const callbackURL = urlObj.searchParams.get('callbackURL');

    if (callbackURL) {
      // Only modify the callbackURL if it doesn't already include the locale
      if (!callbackURL.match(new RegExp(`^/${locale}(/|$)`))) {
        // Add locale to the callbackURL
        const localizedCallbackURL = callbackURL.startsWith('/')
          ? `/${locale}${callbackURL}`
          : `/${locale}/${callbackURL}`;

        // Update the search parameter
        urlObj.searchParams.set('callbackURL', localizedCallbackURL);
      }
    }

    return urlObj.toString();
  } catch (error) {
    // If URL parsing fails, return the original URL
    console.warn('Failed to parse URL for locale insertion:', url, error);
    return url;
  }
}

/**
 * Get the URL of the image, if the image is a relative path, it will be prefixed with the base URL
 * @param image - The image URL
 * @returns The URL of the image
 */
export function getImageUrl(image: string): string {
  if (image.startsWith('http://') || image.startsWith('https://')) {
    return image;
  }
  if (image.startsWith('/')) {
    return `${getBaseUrl()}${image}`;
  }
  return `${getBaseUrl()}/${image}`;
}

/**
 * Get the Stripe dashboard customer URL
 * @param customerId - The Stripe customer ID
 * @returns The Stripe dashboard customer URL
 */
export function getStripeDashboardCustomerUrl(customerId: string): string {
  if (process.env.NODE_ENV === 'development') {
    return `https://dashboard.stripe.com/test/customers/${customerId}`;
  }
  return `https://dashboard.stripe.com/customers/${customerId}`;
}
