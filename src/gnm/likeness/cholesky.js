// Factors a symmetric positive matrix of n rows in place, or says that it is not one.
export function cholesky(A,n){
  for(let j=0;j<n;j++){
    const J=j*n
    let d=A[J+j]
    for(let k=0;k<j;k++)d-=A[J+k]*A[J+k]
    if(!(d>0))return false
    d=A[J+j]=Math.sqrt(d)
    for(let i=j+1;i<n;i++){
      const I=i*n
      let s=A[I+j]
      for(let k=0;k<j;k++)s-=A[I+k]*A[J+k]
      A[I+j]=s/d
    }
  }
  return true
}
// Solve with the factor and with its transpose, in place.
export function forward(A,n,b){
  for(let i=0;i<n;i++){let s=b[i];for(let k=0;k<i;k++)s-=A[i*n+k]*b[k];b[i]=s/A[i*n+i]}
}
export function backward(A,n,b){
  for(let i=n-1;i>=0;i--){let s=b[i];for(let k=i+1;k<n;k++)s-=A[k*n+i]*b[k];b[i]=s/A[i*n+i]}
}
