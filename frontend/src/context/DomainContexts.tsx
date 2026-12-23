import React,{createContext,useContext,useMemo} from 'react';
import type {Map2MedicContextType as State} from './CareXContext';

const authKeys=['isLoggedIn','isAuthResolved','authenticatedRole','activeRole','openAuthModal','logout'] as const;
const addressKeys=['selectedAddress','deliveryAddress','openAddressModal','closeAddressModal','savedAddresses','setSelectedAddress'] as const;
const notificationKeys=['notifications','unreadNotifCount','markNotificationRead','markAllNotificationsRead','clearAllNotifications','fetchNotifications','setActiveTab','activeRole'] as const;
const cartKeys=['cartItems','addToCart','updateCartQuantity','removeFromCart','clearCart','submitOrderFromCart'] as const;
type Domain<K extends readonly (keyof State)[]> = Pick<State,K[number]>;
const Auth=createContext<Domain<typeof authKeys>|undefined>(undefined);
const Addresses=createContext<Domain<typeof addressKeys>|undefined>(undefined);
const Notifications=createContext<Domain<typeof notificationKeys>|undefined>(undefined);
const Cart=createContext<Domain<typeof cartKeys>|undefined>(undefined);
function useDomainValue<K extends readonly (keyof State)[]>(value:State,keys:K):Domain<K>{
 // Each domain has a fixed dependency list. Consumers are notified only when its fields change.
 return useMemo(()=>Object.fromEntries(keys.map(key=>[key,value[key]])) as Domain<K>,keys.map(key=>value[key]));
}
export function DomainProviders({value,children}:{value:State;children:React.ReactNode}){
 const auth=useDomainValue(value,authKeys),addresses=useDomainValue(value,addressKeys),notifications=useDomainValue(value,notificationKeys),cart=useDomainValue(value,cartKeys);
 return <Auth.Provider value={auth}><Addresses.Provider value={addresses}><Notifications.Provider value={notifications}><Cart.Provider value={cart}>{children}</Cart.Provider></Notifications.Provider></Addresses.Provider></Auth.Provider>;
}
function required<T>(value:T|undefined){if(!value)throw Error('Domain hook requires CareXProvider');return value;}
export function useAuth(){return required(useContext(Auth));}
export function useAddresses(){return required(useContext(Addresses));}
export function useNotifications(){return required(useContext(Notifications));}
export function useCart(){return required(useContext(Cart));}
