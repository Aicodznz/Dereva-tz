import React, { Suspense } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../AuthContext';
import { lazyWithRetry } from '../lib/lazyWithRetry';

const CustomerDashboard = lazyWithRetry(() => import('./CustomerDashboard'));
const VendorDashboard = lazyWithRetry(() => import('./VendorDashboard'));
const SalonVendorDashboard = lazyWithRetry(() => import('./SalonVendorDashboard'));
const RiderDashboard = lazyWithRetry(() => import('./RiderDashboard'));
const AdminDashboard = lazyWithRetry(() => import('./AdminDashboard'));
const ParcelPartnerController = lazyWithRetry(() => import('./parcel/partner/ParcelPartnerController'));

function DashboardRoleFallback() {
  return (
    <div className="flex flex-col items-center justify-center h-64 gap-3">
      <div className="w-7 h-7 rounded-full border-4 border-primary border-t-transparent animate-spin" />
      <span className="text-xs font-medium text-muted-foreground">Inafungua dashibodi...</span>
    </div>
  );
}

export default function Dashboard() {
  const { user, profile, loading } = useAuth();

  if (loading) return <div className="flex items-center justify-center h-64">Loading...</div>;

  if (!user) return <Navigate to="/login" replace />;

  if (!profile) return <div className="flex items-center justify-center h-64">Inapakia wasifu wako...</div>;

  const role = String(profile.role || '').toLowerCase();
  const emailLower = String(profile.email || user.email || '').toLowerCase();

  const renderRoleView = () => {
    switch (role) {
      case 'admin':
        return <AdminDashboard />;
      case 'wakala':
      case 'agent':
        return <Navigate to="/wakala/dashboard" replace />;
      case 'merchant_pos':
      case 'merchant':
        return <Navigate to="/merchant/dashboard" replace />;
      case 'vendor':
        if (profile.category === 'salon') {
          return <SalonVendorDashboard />;
        }
        return <VendorDashboard />;
      case 'rider':
      case 'driver':
        if (profile.driverType === 'delivery') {
          return <ParcelPartnerController />;
        }
        return <RiderDashboard />;
      case 'customer':
      default:
        if (
          Boolean((profile as any).wakalaId || (profile as any).wakalaStationId || (profile as any).wakalaCode || (profile as any).agentName) ||
          typeof (profile as any).wakalaFloatBalance === 'number' ||
          emailLower.endsWith('@wakala.papo.tz')
        ) {
          return <Navigate to="/wakala/dashboard" replace />;
        }
        if (
          Boolean((profile as any).posTerminalId || (profile as any).merchantStationId || (profile as any).merchantStoreName) ||
          emailLower.endsWith('@merchant.papo.tz')
        ) {
          return <Navigate to="/merchant/dashboard" replace />;
        }
        // Fallback: If user has registered driver fields (driverType, licensePlate, vehicleType)
        if (profile.driverType || profile.licensePlate || profile.vehicleType) {
          if (profile.driverType === 'delivery') {
            return <ParcelPartnerController />;
          }
          return <RiderDashboard />;
        }
        return <CustomerDashboard />;
    }
  };

  return <Suspense fallback={<DashboardRoleFallback />}>{renderRoleView()}</Suspense>;
}
