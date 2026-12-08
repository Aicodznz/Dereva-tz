import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../AuthContext';
import CustomerDashboard from './CustomerDashboard';
import VendorDashboard from './VendorDashboard';
import SalonVendorDashboard from './SalonVendorDashboard';
import RiderDashboard from './RiderDashboard';
import AdminDashboard from './AdminDashboard';
import ParcelHome from './parcel/ParcelHome';
import ParcelPartnerController from './parcel/partner/ParcelPartnerController';

export default function Dashboard() {
  const { user, profile, loading } = useAuth();

  if (loading) return <div className="flex items-center justify-center h-64">Loading...</div>;

  if (!user) return <Navigate to="/login" replace />;

  if (!profile) return <div className="flex items-center justify-center h-64">Inapakia wasifu wako...</div>;

  console.log('Current profile role:', profile.role);

  switch (profile.role) {
    case 'admin':
      return <AdminDashboard />;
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
      // Fallback: If user has registered driver fields (driverType, licensePlate, vehicleType)
      if (profile.driverType || profile.licensePlate || profile.vehicleType) {
        if (profile.driverType === 'delivery') {
          return <ParcelPartnerController />;
        }
        return <RiderDashboard />;
      }
      return <CustomerDashboard />;
  }
}
