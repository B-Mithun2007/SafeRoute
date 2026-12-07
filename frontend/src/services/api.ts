/**
 * Central Axios API Client configuration.
 * Configured with dynamic baseURL, timeouts, and error interceptors.
 */
import axios, { AxiosError, AxiosInstance, InternalAxiosRequestConfig } from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Config } from '../constants/config';
import { tokenStorage } from './tokenStorage';

let unauthorizedHandler: (() => void) | null = null;

export const setUnauthorizedHandler = (handler: (() => void) | null): void => {
  unauthorizedHandler = handler;
};

// Create singleton Axios client
export const apiClient: AxiosInstance = axios.create({
  baseURL: Config.API_BASE_URL,
  timeout: Config.API_TIMEOUT_MS,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

// Request Interceptor: Attach Auth Token if present
apiClient.interceptors.request.use(
  async (config: InternalAxiosRequestConfig) => {
    try {
      const token = await tokenStorage.getToken();
      if (token && config.headers) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      // Non-blocking fallback if storage read fails
    }
    return config;
  },
  (error: AxiosError) => Promise.reject(error)
);

const _getFriendlyHttpMessage = (status: number, serverDetail?: string): string => {
  switch (status) {
    case 401:
      return serverDetail || 'Your session has expired. Please sign in again.';
    case 403:
      return serverDetail || 'Access denied. Your account does not have permission for this action.';
    case 404:
      return serverDetail || 'The requested resource or route could not be found.';
    case 422:
      return serverDetail || 'The submitted coordinates or parameters are invalid.';
    case 502:
    case 503:
      return 'The routing service is temporarily unavailable. Please try again shortly.';
    case 504:
      return 'The routing service timed out. Please try again.';
    default:
      return serverDetail || 'An unexpected server error occurred. Please try again.';
  }
};

// Response Interceptor: Format standard errors and handle session expiration
apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    if (!error.response) {
      return Promise.reject({
        message: 'Unable to reach SafeRoute backend. Please check your network connection or server status.',
        isNetworkError: true,
      });
    }

    const status = error.response.status;
    const requestUrl = error.config?.url || '';
    const isAuthEndpoint =
      requestUrl.includes('/api/auth/login') || requestUrl.includes('/api/auth/register');

    if (status === 401 && !isAuthEndpoint) {
      try {
        await Promise.all([
          tokenStorage.removeToken(),
          AsyncStorage.removeItem(Config.STORAGE_KEYS.USER_PROFILE),
        ]);
      } catch {
        // Non-blocking cleanup
      }
      if (unauthorizedHandler) {
        unauthorizedHandler();
      }
    }

    const rawDetail = (error.response.data as { detail?: unknown })?.detail;
    const serverDetail = typeof rawDetail === 'string' ? rawDetail : undefined;

    return Promise.reject({
      status,
      message: _getFriendlyHttpMessage(status, serverDetail),
      data: error.response.data,
      isNetworkError: false,
    });
  }
);

export default apiClient;
