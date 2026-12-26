import { lazy, Suspense, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CircleUserRound, Link2, LogOut } from "lucide-react";

import { useImageFallback } from "@/components/entity-image";
import { useLogin } from "@/components/sign-in";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import {
  safeReturnTarget,
  signOutSession,
  useHydratedSession,
  type ClientSession,
} from "@/lib/auth-client";

const MiniAccountLinkDialog = lazy(() =>
  import("@/components/mini-account-link-dialog").then((module) => ({
    default: module.MiniAccountLinkDialog,
  })),
);

export function useAccount() {
  const { data: session, isPending } = useHydratedSession();
  const { loggingIn, login } = useLogin();

  return {
    user: session?.user ?? null,
    isPending,
    loggingIn,
    login: () =>
      void login(safeReturnTarget(`${window.location.pathname}${window.location.search}`)),
  };
}

export function AccountAvatar({ image }: { image?: string | null }) {
  const avatar = useImageFallback(image ?? null);

  return (
    <span className="bg-muted relative flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full">
      <CircleUserRound className="size-5" />
      {!avatar.failed && (
        <img
          src={image ?? undefined}
          alt=""
          className="bg-muted absolute inset-0 size-full object-cover"
          referrerPolicy="no-referrer"
          {...avatar.imageProps}
        />
      )}
    </span>
  );
}

export function AccountMenu({
  trigger,
  header,
  children,
  ...contentProps
}: {
  trigger: React.ReactElement;
  /** 触发器本身不显示用户信息时，在菜单顶部补充。 */
  header?: React.ReactNode;
  children: React.ReactNode;
} & Pick<React.ComponentProps<typeof DropdownMenuContent>, "side" | "align" | "className">) {
  const queryClient = useQueryClient();
  const [signingOut, setSigningOut] = useState(false);
  const [accountLinkOpen, setAccountLinkOpen] = useState(false);
  // 关联弹窗连同二维码编码器按需加载，首次打开后保持挂载以保留关闭动画。
  const [accountLinkRequested, setAccountLinkRequested] = useState(false);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={trigger}>{children}</DropdownMenuTrigger>
        <DropdownMenuContent {...contentProps}>
          {header}
          <DropdownMenuItem
            onClick={() => {
              setAccountLinkRequested(true);
              setAccountLinkOpen(true);
            }}
          >
            <Link2 />
            关联番迹
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            disabled={signingOut}
            onClick={async () => {
              setSigningOut(true);
              const result = await signOutSession(queryClient);
              setSigningOut(false);
              if (result.error) {
                toast.add({
                  title: "退出登录失败，请重试。",
                  type: "error",
                  priority: "high",
                });
              }
            }}
          >
            {signingOut ? <Spinner /> : <LogOut />}
            退出登录
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {accountLinkRequested && (
        <Suspense fallback={null}>
          <MiniAccountLinkDialog open={accountLinkOpen} onOpenChange={setAccountLinkOpen} />
        </Suspense>
      )}
    </>
  );
}

export function AccountName({ user }: { user: ClientSession["user"] }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block truncate">{user.name}</span>
      <span className="text-muted-foreground block truncate text-xs">{user.email}</span>
    </span>
  );
}

/** 移动端顶栏的账户入口；桌面端使用侧栏底部的账户区域。 */
export function HeaderAccount() {
  const { user, isPending, loggingIn, login } = useAccount();

  if (isPending) {
    return (
      <span className="flex size-9 items-center justify-center">
        <Skeleton shape="pill" className="size-8" />
      </span>
    );
  }

  if (!user) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="登录"
        disabled={loggingIn}
        onClick={login}
      >
        {loggingIn ? <Spinner /> : <CircleUserRound />}
      </Button>
    );
  }

  return (
    <AccountMenu
      trigger={<Button variant="ghost" size="icon" aria-label={`账户：${user.name}`} />}
      header={
        <div className="flex px-3 py-2 text-sm">
          <AccountName user={user} />
        </div>
      }
      align="end"
      className="w-56"
    >
      <AccountAvatar image={user.image} />
    </AccountMenu>
  );
}
