import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import toast from 'react-hot-toast';
import { Type, MapPin, CalendarDays, Image, Tag, Users2, AlignLeft, Save, ArrowLeft, IndianRupee } from 'lucide-react';
import api from '../../api/axios';
import Loader from '../../components/ui/Loader';

const Field = ({ icon: Icon, label, children }) => (
  <div className="space-y-1.5">
    <label className="text-xs font-medium text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
      <Icon size={12} className="text-cyan-400" />
      {label}
    </label>
    {children}
  </div>
);

const EditEventPage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [form, setForm] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    api.get(`/events/${id}`)
      .then(({ data }) => setForm(data.event))
      .catch(() => toast.error('Failed to load event'))
      .finally(() => setLoading(false));
  }, [id]);

  const handleChange = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  const handleQrUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setForm((prev) => ({ ...prev, gpayQrImage: reader.result }));
    reader.onerror = () => toast.error('Failed to read QR image');
    reader.readAsDataURL(file);
  };

  const submit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.put(`/events/${id}`, form);
      toast.success('Event updated successfully!');
      setTimeout(() => navigate('/admin/events'), 1000);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update event');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <Loader />;
  if (!form) return <div className="glass-card p-6">Event not found.</div>;

  return (
    <motion.section
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      className="max-w-2xl mx-auto"
    >
      <button
        onClick={() => navigate(-1)}
        className="flex items-center gap-1.5 text-sm text-slate-400 hover:text-white transition mb-5"
      >
        <ArrowLeft size={14} />
        Back to Events
      </button>

      <div className="mb-5">
        <h1 className="text-2xl font-bold">Edit Event</h1>
        <p className="text-sm text-slate-400 mt-0.5">Update event details including GPay QR</p>
      </div>

      <form onSubmit={submit} className="glass-card p-6 space-y-5">
        {/* row 1 */}
        <div className="grid md:grid-cols-2 gap-5">
          <Field icon={Type} label="Event Title">
            <input className="input-modern" placeholder="e.g. Tech Summit 2025" name="title" value={form.title} onChange={handleChange} required />
          </Field>
          <Field icon={MapPin} label="Location">
            <input className="input-modern" placeholder="e.g. San Francisco, CA" name="location" value={form.location} onChange={handleChange} required />
          </Field>
        </div>

        {/* row 2 */}
        <div className="grid md:grid-cols-2 gap-5">
          <Field icon={CalendarDays} label="Date & Time">
            <input className="input-modern" type="datetime-local" name="date" value={form.date?.slice(0, 16) || ''} onChange={handleChange} required />
          </Field>
          <Field icon={Image} label="Image URL">
            <input className="input-modern" placeholder="https://example.com/image.jpg" name="imageUrl" value={form.imageUrl} onChange={handleChange} />
          </Field>
        </div>

        {/* row 3 */}
        <div className="grid md:grid-cols-2 gap-5">
          <Field icon={Tag} label="Category">
            <select className="input-modern" name="category" value={form.category} onChange={handleChange}>
              <option>General</option>
              <option>Tech</option>
              <option>Music</option>
              <option>Business</option>
            </select>
          </Field>
          <Field icon={Users2} label="Capacity">
            <input className="input-modern" type="number" min="1" name="capacity" value={form.capacity} onChange={handleChange} />
          </Field>
        </div>

        <div className="grid md:grid-cols-2 gap-5">
          <Field icon={IndianRupee} label="Ticket Price (INR)">
            <input className="input-modern" type="number" min="0" name="price" value={form.price} onChange={handleChange} required />
          </Field>
        </div>

        {/* GPay QR Section - Highlighted */}
        <div className="border border-amber-400/30 bg-amber-400/5 rounded-xl p-4 space-y-3">
          <h3 className="text-sm font-semibold text-amber-300">📲 Payment QR Code</h3>
          <div className="grid md:grid-cols-2 gap-5">
            <Field icon={Image} label="GPay QR Image URL">
              <input className="input-modern" placeholder="https://example.com/gpay-qr.png" name="gpayQrImage" value={form.gpayQrImage} onChange={handleChange} />
            </Field>
            <Field icon={Image} label="Or Upload GPay QR File">
              <input className="input-modern" type="file" accept="image/*" onChange={handleQrUpload} />
            </Field>
          </div>
          {form.gpayQrImage && (
            <div className="rounded-lg border border-white/10 bg-white p-2 h-40 flex items-center justify-center">
              <img src={form.gpayQrImage} alt="gpay qr preview" className="h-full object-contain" onError={(e) => { e.target.style.display = 'none'; }} />
            </div>
          )}
        </div>

        {/* description */}
        <Field icon={AlignLeft} label="Description">
          <textarea
            className="input-modern resize-none"
            rows="5"
            placeholder="Describe what attendees can expect…"
            name="description"
            value={form.description}
            onChange={handleChange}
            required
          />
        </Field>

        <button
          type="submit"
          disabled={submitting}
          className="btn-primary w-full py-3 flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {submitting ? <span className="h-4 w-4 rounded-full border-2 border-white/30 border-t-white animate-spin" /> : <Save size={16} />}
          {submitting ? 'Saving…' : 'Save Changes'}
        </button>
      </form>
    </motion.section>
  );
};

export default EditEventPage;
