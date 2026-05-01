import axios, { type AxiosRequestConfig } from 'axios';

const instance = axios.create({ baseURL: '/api' });

export const axiosInstance = <T>(
  config: AxiosRequestConfig,
  options?: AxiosRequestConfig,
): Promise<T> => instance({ ...config, ...options }).then((res) => res.data as T);

export type ErrorType<Error> = Error;
