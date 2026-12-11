import { type NextRequest, NextResponse } from 'next/server';

/**
 * 同源校验，防止第三方页面通过 <img>、链接等发起的“退出 CSRF”。
 *
 * 现代浏览器会带 Sec-Fetch-Site；没带时回退到 Origin/Referer 对比 Host。
 * 非浏览器请求（如 curl、健康检查）不带这些头，按直接访问放行。
 */
function isSameOrigin(request: NextRequest): boolean {
  const site = request.headers.get('sec-fetch-site');
  if (site) {
    return site === 'same-origin' || site === 'none';
  }

  const source =
    request.headers.get('origin') ?? request.headers.get('referer');
  if (!source) {
    return true;
  }

  try {
    return new URL(source).host === request.headers.get('host');
  } catch {
    return false;
  }
}

/**
 * 清除失效的 Better Auth 会话 Cookie，然后回到登录页。
 *
 * 场景：Cookie 存在但服务端会话已失效（过期、被撤销、用户被删除或封禁）。
 * 此时受保护布局检测到 session 为空，如果直接跳登录页，
 * 中间件又会按“已登录”把请求弹回仪表盘，形成无限重定向。
 * 因此先经过这里清掉会话 Cookie，再进入登录页。
 */
export function GET(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ message: 'Forbidden' }, { status: 403 });
  }

  const response = NextResponse.redirect(new URL('/auth/login', request.url));

  // 同时清除 session_token / session_data 及其 __Secure- 前缀版本
  for (const { name } of request.cookies.getAll()) {
    if (name.includes('better-auth.session')) {
      response.cookies.delete(name);
    }
  }

  return response;
}
