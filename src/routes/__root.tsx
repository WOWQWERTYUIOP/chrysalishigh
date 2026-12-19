import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import { toast } from "sonner";
import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { ThemeProvider } from "@/lib/theme";
import { Toaster } from "@/components/ui/sonner";
import {
  consumePendingPersistenceEvents,
  erpRepo,
  getLastPersistenceError,
  subscribePersistenceEvents,
  type PersistenceEvent,
} from "@/lib/storage/repository";

function NotFoundComponent() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-4">
      <div className="max-w-md text-center">
        <div className="mono text-[80px] font-semibold leading-none text-[color:var(--signal)]">
          404
        </div>
        <h2 className="mt-4 text-xl font-semibold">Page not found</h2>
        <p className="mt-2 text-sm text-[color:var(--ink-soft)]">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <a
          href="/"
          className="mt-6 inline-flex items-center rounded-[14px] bg-[color:var(--signal)] px-4 py-2 text-sm font-medium text-white"
        >
          Go to Dashboard
        </a>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  const persistenceError = getLastPersistenceError();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);
  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold">
          {persistenceError ? "Browser storage error" : "Something went wrong"}
        </h1>
        <p className="mt-2 text-sm text-[color:var(--ink-soft)]">
          {persistenceError
            ? persistenceError.message
            : "You can try refreshing or head back home."}
        </p>
        <div className="mt-6 flex justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="rounded-[14px] bg-[color:var(--signal)] px-4 py-2 text-sm font-medium text-white"
          >
            Try again
          </button>
          <a
            href="/"
            className="rounded-[14px] border border-line bg-paper px-4 py-2 text-sm font-medium"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Chrysalis Student Portal" },
      {
        name: "description",
        content:
          "Chrysalis High's student & parent portal. Preparing children for the exam called LIFE.",
      },
      { property: "og:title", content: "Chrysalis Student Portal" },
      {
        property: "og:description",
        content:
          "Chrysalis High's student & parent portal. Preparing children for the exam called LIFE.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "Chrysalis Student Portal" },
      {
        name: "twitter:description",
        content:
          "Chrysalis High's student & parent portal. Preparing children for the exam called LIFE.",
      },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

const THEME_INIT_SCRIPT = `
  (function() {
    try {
      const stored = localStorage.getItem("chv-theme");
      const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      if (stored === "dark" || (!stored && prefersDark)) {
        document.documentElement.classList.add("dark");
      } else {
        document.documentElement.classList.remove("dark");
      }
    } catch (e) {}
  })();
`;

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function notifyPersistenceToast(ev: PersistenceEvent) {
  if (ev.type === "corruption_recovered") {
    toast.warning(ev.title, {
      description: ev.message,
      duration: 8000,
    });
    return;
  }
  toast.error(ev.title, {
    description: ev.message,
    duration: ev.recoveryResetFailed ? 12000 : 7000,
  });
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();
  useEffect(() => {
    if (typeof window === "undefined") return;
    for (const ev of consumePendingPersistenceEvents()) {
      notifyPersistenceToast(ev);
    }
    const unsubPersistence = subscribePersistenceEvents(notifyPersistenceToast);
    const unsubAuth = erpRepo.onAuthStateChange((event) => {
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      void router.invalidate();
      if (event !== "SIGNED_OUT") void queryClient.invalidateQueries();
    });
    return () => {
      unsubPersistence();
      unsubAuth();
    };
  }, [router, queryClient]);
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <Outlet />
        <Toaster richColors position="top-right" />
      </ThemeProvider>
    </QueryClientProvider>
  );
}
