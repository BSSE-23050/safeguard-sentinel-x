import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { api, getStoredToken, setStoredToken } from '@/lib/api'
import { useTheme } from '@/contexts/ThemeContext'
import type { User } from '@/types'

interface AuthContextValue {
  user: User | null
  loading: boolean
  login: (username: string, password: string) => Promise<void>
  logout: () => Promise<void>
  refreshUser: () => Promise<void>
  setUser: React.Dispatch<React.SetStateAction<User | null>>
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const { setTheme } = useTheme()

  const refreshUser = useCallback(async () => {
    const token = getStoredToken()
    if (!token) {
      setUser(null)
      setLoading(false)
      return
    }
    try {
      const me = await api.getMe()
      setUser(me)
      if (me.theme_preference === 'dark' || me.theme_preference === 'light') {
        setTheme(me.theme_preference)
      }
    } catch {
      setStoredToken(null)
      setUser(null)
    } finally {
      setLoading(false)
    }
  }, [setTheme])

  useEffect(() => {
    void refreshUser()
    const onUnauthorized = () => setUser(null)
    window.addEventListener('safeguard:unauthorized', onUnauthorized)
    return () => window.removeEventListener('safeguard:unauthorized', onUnauthorized)
  }, [refreshUser])

  const login = async (username: string, password: string) => {
    const res = await api.login(username, password)
    setStoredToken(res.access_token)
    setUser(res.user)
    if (res.user.theme_preference === 'dark' || res.user.theme_preference === 'light') {
      setTheme(res.user.theme_preference)
    }
  }

  const logout = async () => {
    try {
      await api.logout()
    } catch {
      // ignore logout error if token expired
    }
    setStoredToken(null)
    setUser(null)
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, refreshUser, setUser }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
