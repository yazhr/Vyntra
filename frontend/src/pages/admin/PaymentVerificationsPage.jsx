import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import api from '../../api/axios';

const PaymentVerificationsPage = () => {
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [processingRef, setProcessingRef] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/tickets/payment/admin/pending');
      setPayments(data.payments || []);
    } catch {
      toast.error('Failed to load pending payments');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const verify = async (paymentRef, action) => {
    const reviewNote = action === 'reject' ? window.prompt('Enter rejection reason (optional):', '') || '' : '';
    setProcessingRef(paymentRef);
    try {
      const { data } = await api.post('/tickets/payment/admin/verify', { paymentRef, action, reviewNote });
      toast.success(data.message || 'Updated');
      setPayments((prev) => prev.filter((p) => p.paymentRef !== paymentRef));
    } catch (err) {
      toast.error(err.response?.data?.message || 'Verification failed');
    } finally {
      setProcessingRef('');
    }
  };

  return (
    <section className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Payment Verifications</h1>
        <p className="text-sm text-slate-400 mt-0.5">
          {loading ? 'Loading…' : `${payments.length} pending payment${payments.length !== 1 ? 's' : ''}`}
        </p>
      </div>

      <div className="space-y-4">
        {payments.map((payment) => (
          <div key={payment.paymentRef} className="glass-card p-4 grid lg:grid-cols-[1fr_220px] gap-4 items-start">
            <div className="space-y-2 text-sm">
              <p><span className="text-slate-400">Payment Ref:</span> {payment.paymentRef}</p>
              <p><span className="text-slate-400">User:</span> {payment.userId?.name} ({payment.userId?.email})</p>
              <p><span className="text-slate-400">Event:</span> {payment.eventId?.title}</p>
              <p><span className="text-slate-400">Amount:</span> ₹{Number(payment.amount || 0).toLocaleString('en-IN')}</p>
              <p><span className="text-slate-400">Txn ID:</span> {payment.transactionId || '—'}</p>
              <div className="flex gap-2 pt-1">
                <button
                  onClick={() => verify(payment.paymentRef, 'approve')}
                  disabled={processingRef === payment.paymentRef}
                  className="btn-primary px-4 py-2 disabled:opacity-60"
                >
                  Approve
                </button>
                <button
                  onClick={() => verify(payment.paymentRef, 'reject')}
                  disabled={processingRef === payment.paymentRef}
                  className="btn-ghost px-4 py-2 text-rose-300 border-rose-400/20 disabled:opacity-60"
                >
                  Reject
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-black/20 p-2 h-48 flex items-center justify-center">
              {payment.proofScreenshot ? (
                <img src={payment.proofScreenshot} alt="payment proof" className="h-full w-full object-contain rounded" />
              ) : (
                <p className="text-xs text-slate-500">No screenshot</p>
              )}
            </div>
          </div>
        ))}

        {!loading && payments.length === 0 && (
          <div className="glass-card p-10 text-center text-sm text-slate-500">No pending payment proofs.</div>
        )}
      </div>
    </section>
  );
};

export default PaymentVerificationsPage;
