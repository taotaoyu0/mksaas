/**
 * 判断哪些第三方登录是真正可用的
 *
 * 只有在对应的 client id / secret 都配置了的情况下才算可用，
 * 否则登录页不应该渲染出点了就报错的按钮。
 *
 * 注意：这里读取的是服务端环境变量，只能在 Server Component /
 * Server Action / Route Handler 中调用，不能放进客户端组件。
 */
export interface ConfiguredSocialProviders {
  github: boolean;
  google: boolean;
}

export function getConfiguredSocialProviders(): ConfiguredSocialProviders {
  return {
    github: Boolean(
      process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET
    ),
    google: Boolean(
      process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
    ),
  };
}
