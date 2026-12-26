import { Link, useRouterState } from "@tanstack/react-router";
import { ChevronsUpDown, LogIn, Tv } from "lucide-react";

import { AccountAvatar, AccountMenu, AccountName, useAccount } from "@/components/account-menu";
import { NAVIGATION_ITEMS } from "@/components/navigation";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";

export function AppSidebar(props: React.ComponentProps<typeof Sidebar>) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { isMobile } = useSidebar();

  // 移动端由底部标签栏和顶栏承担导航与账户入口。
  if (isMobile) return null;

  return (
    <Sidebar collapsible="icon" className="*:data-[slot=sidebar-inner]:bg-sidebar/50" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" tooltip="Bangumi X" render={<Link to="/" />}>
              <span className="bg-sidebar-primary text-sidebar-primary-foreground flex aspect-square size-8 items-center justify-center rounded-lg">
                <Tv />
              </span>
              <span className="truncate font-semibold">Bangumi X</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {NAVIGATION_ITEMS.map(({ label, icon: Icon, link, isActive }) => (
                <SidebarMenuItem key={label}>
                  <SidebarMenuButton isActive={isActive(pathname)} tooltip={label} render={link}>
                    <Icon />
                    <span>{label}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarAccount />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

function SidebarAccount() {
  const { user, isPending, loggingIn, login } = useAccount();

  if (isPending) {
    return (
      <div className="flex h-14 items-center gap-2 px-3 group-data-[collapsible=icon]:size-8! group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:p-0!">
        <Skeleton shape="pill" className="size-8" />
        <Skeleton className="h-4 flex-1 group-data-[collapsible=icon]:hidden" />
      </div>
    );
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        {user ? (
          <AccountMenu
            trigger={<SidebarMenuButton size="lg" tooltip={user.name} />}
            side="top"
            align="start"
          >
            <AccountAvatar image={user.image} />
            <AccountName user={user} />
            <ChevronsUpDown />
          </AccountMenu>
        ) : (
          <SidebarMenuButton size="lg" tooltip="登录" disabled={loggingIn} onClick={login}>
            <span className="flex size-8 shrink-0 items-center justify-center">
              {loggingIn ? <Spinner /> : <LogIn />}
            </span>
            <span>登录</span>
          </SidebarMenuButton>
        )}
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
