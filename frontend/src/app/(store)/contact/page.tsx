'use client';

import { useState } from 'react';
import { Phone, Mail, MapPin, Send } from 'lucide-react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios';
import { FadeIn, StaggerContainer, StaggerItem, SlideIn } from '@/components/transitions';
import { useStoreSettings } from '@/hooks/use-store-settings';
import { PhoneField } from '@/components/client/forms/phone-field';
import { phoneValueProblem, phoneValueToE164 } from '@/lib/phone';
import { EMAIL_MESSAGE, isValidEmail } from '@/lib/email';
import { errorMessage } from '@/lib/api-error';

const contactSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  // The server's checks (validator's isEmail; an optional mobile number, sent as E.164)
  email: z.string().trim().refine(isValidEmail, EMAIL_MESSAGE),
  phone: z.string().superRefine((value, ctx) => {
    const problem = phoneValueProblem(value, false);
    if (problem) ctx.addIssue({ code: 'custom', message: problem });
  }),
  subject: z.string().min(3, 'Subject must be at least 3 characters'),
  message: z.string().min(10, 'Message must be at least 10 characters'),
});

type ContactFormData = z.infer<typeof contactSchema>;

export default function ContactPage() {
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Phone, email and address from admin Settings; an empty one is not shown
  const { contact } = useStoreSettings();
  
  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors },
  } = useForm<ContactFormData>({
    resolver: zodResolver(contactSchema),
    mode: 'onTouched',
    defaultValues: { name: '', email: '', phone: '', subject: '', message: '' },
  });

  const onSubmit = async (data: ContactFormData) => {
    setIsSubmitting(true);
    try {
      const phone = phoneValueToE164(data.phone);
      await axiosInstance.post('/contact', { ...data, email: data.email.trim(), phone: phone ?? undefined });
      toast.success('Message sent successfully! We\'ll get back to you soon.');
      reset();
    } catch (error) {
      console.error('Contact form error:', error);
      toast.error(errorMessage(error, 'Failed to send message. Please try again.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <div className="min-h-screen">
        {/* Hero Section */}
        <section className="bg-ivory py-20">
          <div className="container mx-auto px-4 lg:px-8 max-w-[1600px]">
            <FadeIn delay={0.1}>
              <h1 className="font-display font-normal text-jade-800 text-4xl md:text-5xl lg:text-6xl mb-6 text-center">
                Get In Touch
              </h1>
            </FadeIn>
            <FadeIn delay={0.3}>
              <p className="text-lg text-ink-muted max-w-3xl mx-auto text-center">
                Have a question or need assistance? We&apos;re here to help. Reach out to us anytime.
              </p>
            </FadeIn>
          </div>
        </section>

        {/* Contact Content */}
        <section className="py-20">
          <div className="container mx-auto px-4 lg:px-8 max-w-[1600px]">
            <div className="grid lg:grid-cols-2 gap-12 lg:gap-16">
              
              {/* Left Side - Contact Information */}
              <div className="space-y-8">
                <FadeIn delay={0.1}>
                  <h2 className="font-display font-normal text-jade-800 text-3xl mb-8">
                    Contact Information
                  </h2>
                </FadeIn>
                
                <StaggerContainer className="space-y-6">
                  {contact.phone && (
                    <StaggerItem>
                      <div className="flex gap-4 items-start">
                        <div className="w-12 h-12 rounded-full border border-gilt-500 flex items-center justify-center flex-shrink-0">
                          <Phone className="h-5 w-5 text-gilt-700" strokeWidth={1.4} aria-hidden="true" />
                        </div>
                        <div>
                          <h3 className="font-display font-normal text-jade-800 text-sm mb-2">Phone</h3>
                          <a href={contact.phoneHref} className="sf-hit text-ink-muted text-lg hover:text-jade-800">
                            {contact.phone}
                          </a>
                        </div>
                      </div>
                    </StaggerItem>
                  )}

                  {contact.email && (
                    <StaggerItem>
                      <div className="flex gap-4 items-start">
                        <div className="w-12 h-12 rounded-full border border-gilt-500 flex items-center justify-center flex-shrink-0">
                          <Mail className="h-5 w-5 text-gilt-700" strokeWidth={1.4} aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-display font-normal text-jade-800 text-sm mb-2">Email</h3>
                          <a
                            href={`mailto:${contact.email}`}
                            className="sf-hit text-ink-muted text-lg break-all hover:text-jade-800"
                          >
                            {contact.email}
                          </a>
                        </div>
                      </div>
                    </StaggerItem>
                  )}

                  {contact.addressLines.length > 0 && (
                    <StaggerItem>
                      <div className="flex gap-4 items-start">
                        <div className="w-12 h-12 rounded-full border border-gilt-500 flex items-center justify-center flex-shrink-0">
                          <MapPin className="h-5 w-5 text-gilt-700" strokeWidth={1.4} aria-hidden="true" />
                        </div>
                        <div>
                          <h3 className="font-display font-normal text-jade-800 text-sm mb-2">Address</h3>
                          <p className="text-ink-muted text-lg">
                            {contact.addressLines.map((line) => (
                              <span key={line} className="block">
                                {line}
                              </span>
                            ))}
                          </p>
                        </div>
                      </div>
                    </StaggerItem>
                  )}

                </StaggerContainer>
                {!contact.hasAny && (
                  <p className="text-ink-muted">Send us a message with the form and we will reply by email.</p>
                )}
              </div>

              {/* Right Side - Contact Form */}
              <div>
                <FadeIn delay={0.2}>
                  <div className="bg-paper border border-rule p-8 lg:p-12">
                    <h2 className="font-display font-normal text-jade-800 text-3xl mb-8">
                      Send Us a Message
                    </h2>
                    
                    <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
                      <div>
                        <label htmlFor="name" className="sf-label">
                          Full Name *
                        </label>
                        <input
                          id="name"
                          {...register('name')}
                          placeholder="Your name"
                          className="sf-field"
                        />
                        {errors.name && (
                          <p className="text-sm text-ruby mt-1">{errors.name.message}</p>
                        )}
                      </div>

                      <div>
                        <label htmlFor="email" className="sf-label">
                          Email Address *
                        </label>
                        <input
                          id="email"
                          type="email"
                          {...register('email')}
                          autoComplete="email"
                          placeholder="you@example.com"
                          className="sf-field"
                        />
                        {errors.email && (
                          <p className="text-sm text-ruby mt-1">{errors.email.message}</p>
                        )}
                      </div>

                      <Controller
                        control={control}
                        name="phone"
                        render={({ field }) => (
                          <PhoneField
                            id="phone"
                            label="Phone Number"
                            value={field.value ?? ''}
                            onChange={field.onChange}
                            onBlur={field.onBlur}
                            error={errors.phone?.message}
                            hint="Optional, if you would like a call back."
                          />
                        )}
                      />

                      <div>
                        <label htmlFor="subject" className="sf-label">
                          Subject *
                        </label>
                        <input
                          id="subject"
                          {...register('subject')}
                          placeholder="How can we help?"
                          className="sf-field"
                        />
                        {errors.subject && (
                          <p className="text-sm text-ruby mt-1">{errors.subject.message}</p>
                        )}
                      </div>

                      <div>
                        <label htmlFor="message" className="sf-label">
                          Message *
                        </label>
                        <textarea
                          id="message"
                          {...register('message')}
                          placeholder="Tell us more about your inquiry..."
                          rows={6}
                          className="sf-field resize-none"
                        />
                        {errors.message && (
                          <p className="text-sm text-ruby mt-1">{errors.message.message}</p>
                        )}
                      </div>

                      <button
                        type="submit"
                        disabled={isSubmitting}
                        className="sf-btn sf-btn-jade w-full"
                      >
                        {isSubmitting ? (
                          'Sending...'
                        ) : (
                          <>
                            Send Message
                            <Send className="h-4 w-4" strokeWidth={1.5} />
                          </>
                        )}
                      </button>
                    </form>
                  </div>
                </FadeIn>
              </div>

            </div>
          </div>
        </section>

        {/* Quick Contact Section: only when a phone number is set in admin Settings */}
        {contact.phone && (
        <section className="py-20 bg-ivory">
          <div className="container mx-auto px-4 lg:px-8 max-w-[1600px] text-center">
            <FadeIn>
              <h2 className="font-display font-normal text-jade-800 text-3xl mb-4">
                Need Immediate Assistance?
              </h2>
              <p className="text-ink-muted mb-8 text-lg max-w-2xl mx-auto">
                For urgent inquiries or order-related questions, please call us directly
              </p>
              <a
                href={contact.phoneHref}
                className="inline-flex items-center gap-2 border border-jade-800 text-ink px-10 py-4 uppercase tracking-wider text-sm hover:bg-jade-800 hover:text-white transition-colors"
              >
                <Phone className="h-5 w-5" strokeWidth={1.5} />
                Call Now: {contact.phone}
              </a>
            </FadeIn>
          </div>
        </section>
        )}
      </div>
    </>
  );
}
