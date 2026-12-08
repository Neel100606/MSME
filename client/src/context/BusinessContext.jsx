import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import * as businessApi from '../api/businesses';
import { useAuth } from './AuthContext';

const BusinessContext = createContext(null);
const ACTIVE_KEY = 'msme_active_business';

/** Holds the list of the user's businesses and the one currently being worked on. */
export function BusinessProvider({ children }) {
  const { user } = useAuth();
  const [businesses, setBusinesses] = useState([]);
  const [activeId, setActiveId] = useState(() => localStorage.getItem(ACTIVE_KEY));
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    const list = await businessApi.listBusinesses();
    setBusinesses(list);
    setLoaded(true);
    return list;
  }, []);

  useEffect(() => {
    if (!user) {
      setBusinesses([]);
      setLoaded(false);
      return;
    }
    refresh();
  }, [user, refresh]);

  const selectBusiness = useCallback((id) => {
    localStorage.setItem(ACTIVE_KEY, String(id));
    setActiveId(String(id));
  }, []);

  const active = businesses.find((b) => b.id === activeId) || null;

  return (
    <BusinessContext.Provider value={{ businesses, active, loaded, refresh, selectBusiness }}>
      {children}
    </BusinessContext.Provider>
  );
}

export const useBusiness = () => useContext(BusinessContext);
