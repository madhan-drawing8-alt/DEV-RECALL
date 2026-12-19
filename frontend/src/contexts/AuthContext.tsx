import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  ApiClientError,
  clearStoredToken,
  fetchCurrentUser,
  getStoredToken,
  loginUser,
  logoutUser,
  registerUser,
  setStoredToken,
  setUnauthorizedHandler,
  updateProfile,
} from "../services/api";
import type {
  LoginPayload,
  ProfileUpdatePayload,
  RegisterPayload,
  User,
} from "../types/api";

interface AuthContextValue {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  sessionNotice: string | null;
  clearSessionNotice: () => void;
  login: (payload: LoginPayload) => Promise<User>;
  register: (payload: RegisterPayload) => Promise<User>;
  logout: () => Promise<void>;
  updateUserProfile: (payload: ProfileUpdatePayload) => Promise<User>;
}

function formatExpirationNotice(code?: string): string {
  switch (code) {
    case "session_revoked":
      return "Your session was signed out (for example, after a password change or reset). Please sign in again.";
    case "token_expired":
    case "session_expired":
      return "Your session has expired. Please sign in again to continue.";
    default:
      return "Your session is no longer valid. Please sign in again.";
  }
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(() => Boolean(getStoredToken()));
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const clearSessionNotice = useCallback(() => {
    setSessionNotice(null);
  }, []);

  const handleUnauthorized = useCallback((code?: string) => {
    clearStoredToken();
    setUser(null);
    setSessionNotice(formatExpirationNotice(code));
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(handleUnauthorized);
    return () => setUnauthorizedHandler(null);
  }, [handleUnauthorized]);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setIsLoading(false);
      return;
    }

    const controller = new AbortController();
    fetchCurrentUser(controller.signal)
      .then((currentUser) => {
        if (!controller.signal.aborted) {
          setUser(currentUser);
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          clearStoredToken();
          setUser(null);
          if (error instanceof ApiClientError && error.status === 401) {
            setSessionNotice(formatExpirationNotice(error.code));
          }
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });

    return () => controller.abort();
  }, []);

  const login = useCallback(async (payload: LoginPayload) => {
    const result = await loginUser(payload);
    setStoredToken(result.access_token);
    setUser(result.user);
    setSessionNotice(null);
    return result.user;
  }, []);

  const register = useCallback(async (payload: RegisterPayload) => {
    const result = await registerUser(payload);
    setStoredToken(result.access_token);
    setUser(result.user);
    setSessionNotice(null);
    return result.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      if (getStoredToken()) {
        await logoutUser();
      }
    } catch {
      // Clear local session even if server token already expired.
    } finally {
      clearStoredToken();
      setUser(null);
      setSessionNotice(null);
    }
  }, []);

  const updateUserProfile = useCallback(
    async (payload: ProfileUpdatePayload) => {
      const updated = await updateProfile(payload);
      setUser(updated);
      return updated;
    },
    [],
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: user !== null,
        isLoading,
        sessionNotice,
        clearSessionNotice,
        login,
        register,
        logout,
        updateUserProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider.");
  }
  return ctx;
}
