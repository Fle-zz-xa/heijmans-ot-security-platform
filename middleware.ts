import { withAuth } from 'next-auth/middleware'
import { NextResponse } from 'next/server'

export default withAuth(
  function middleware(req) {
    const { pathname } = req.nextUrl
    const userId = (req as any).auth?.user?.id
    
    // Extract project_id from path for ownership checks
    const projectIdMatch = pathname.match(/\/api\/projects\/([^\/]+)/)
    if (projectIdMatch && projectIdMatch[1] !== 'new') {
      const projectId = projectIdMatch[1]
      req.headers.set('x-project-id', projectId)
    }
    
    // Add user ID to headers for API routes
    if (userId) {
      req.headers.set('x-user-id', userId)
    }
    
    return NextResponse.next()
  },
  {
    callbacks: {
      authorized: ({ token }) => !!token,
    },
  }
)

export const config = {
  matcher: [
    '/api/:path*',
    '/projects/:path*',
  ],
}