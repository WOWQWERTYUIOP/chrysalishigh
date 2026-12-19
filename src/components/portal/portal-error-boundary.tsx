import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

interface Props {
  children: ReactNode;
  scopeLabel?: string;
}

interface State {
  hasError: boolean;
  errorMessage: string | null;
}

/**
 * Module-level React Error Boundary so an unexpected error inside a single
 * portal screen never brings down the navigation shell or blocks recovery.
 */
export class PortalErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, errorMessage: null };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error?.message || "An unexpected rendering error occurred.",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[PortalErrorBoundary]", this.props.scopeLabel ?? "portal", error, info);
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: null });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto my-12 max-w-lg rounded-[18px] border border-[color:var(--ember)]/30 bg-paper p-6 text-center shadow-[var(--shadow-card)]">
          <AlertTriangle className="mx-auto h-7 w-7 text-[color:var(--ember)]" aria-hidden />
          <h2 className="mt-3 text-lg font-semibold text-foreground">
            {this.props.scopeLabel
              ? `${this.props.scopeLabel} encountered an error`
              : "This screen encountered an error"}
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-[color:var(--ink-soft)]">
            {this.state.errorMessage ||
              "You can retry rendering this view or navigate to another module."}
          </p>
          <button
            type="button"
            onClick={this.handleReset}
            className="mt-5 inline-flex items-center gap-2 rounded-[12px] bg-[color:var(--signal)] px-4 py-2 text-xs font-semibold text-white transition hover:opacity-90"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden />
            Retry view
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
