import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchUser, logOut } from '../api/client';
import type { User } from '../api/types';

const USER_KEY = ['user'];

/** The logged-in person: undefined while loading, null when nobody is logged in. */
export function useUser() {
  return useQuery({ queryKey: USER_KEY, queryFn: ({ signal }) => fetchUser(signal) }).data;
}

/** Stores who is logged in and forgets everything that belonged to the person before. */
export function useSetUser() {
  const client = useQueryClient();
  return (user: User | null) => {
    client.removeQueries({ queryKey: ['saved'] });
    // Questions say which posts and votes are the person's own. The open page loads them again.
    void client.resetQueries({ queryKey: ['question'] });
    client.setQueryData(USER_KEY, user);
  };
}

export function useLogOut() {
  const setUser = useSetUser();
  return useMutation({ mutationFn: logOut, onSuccess: () => setUser(null) });
}
